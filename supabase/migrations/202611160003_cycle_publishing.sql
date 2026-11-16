-- Match browser text limits (HTML maxlength and JavaScript count UTF-16 units).
create function private.form_length(value text) returns integer
language sql immutable strict set search_path='' as $$
  select length(value) + length(regexp_replace(value, U&'[^\+010000-\+10FFFF]', '', 'g'));
$$;

create function private.form_spaces() returns text
language sql immutable set search_path='' as $$
  select U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
$$;

create function private.valid_definition_text(value jsonb, max_length integer, required boolean default true)
returns boolean language sql immutable set search_path='' as $$
  select jsonb_typeof(value) is not distinct from 'string'
    and private.form_length(value#>>'{}')<=max_length
    and (not required or btrim(value#>>'{}',private.form_spaces())<>'');
$$;

create function private.validate_cycle_definitions(questions jsonb, rubric jsonb) returns void
language plpgsql set search_path='' as $$
declare q jsonb; c jsonb; level jsonb; option jsonb; n numeric;
begin
  if jsonb_typeof(questions) is distinct from 'array' or jsonb_typeof(rubric) is distinct from 'array'
    then raise exception 'Invalid form or rubric definition'; end if;
  if jsonb_array_length(questions)>20 or jsonb_array_length(rubric)>10
    then raise exception 'Invalid configuration: use up to 20 questions and 10 criteria'; end if;
  for q in select * from jsonb_array_elements(questions) loop
    if jsonb_typeof(q) is distinct from 'object'
      or q-array['id','label','hint','type','required','limit','options']<>'{}'::jsonb
      or not private.valid_definition_text(q->'id',80)
      or (q->>'id') !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
      or q->>'id' in ('constructor','prototype')
      or not private.valid_definition_text(q->'label',200)
      or not private.valid_definition_text(q->'hint',1000,false)
      or jsonb_typeof(q->'required') is distinct from 'boolean'
      or jsonb_typeof(q->'type') is distinct from 'string'
      or q->>'type' not in ('short_text','long_text','single_select','multi_select','url')
      or jsonb_typeof(q->'limit') is distinct from 'number'
      then raise exception 'Invalid question definition'; end if;
    n:=(q->>'limit')::numeric;
    if n not between 1 and 4000 or n<>trunc(n)
      then raise exception 'Invalid question character limit'; end if;
    if q->>'type' in ('single_select','multi_select') then
      if jsonb_typeof(q->'options') is distinct from 'array'
        then raise exception 'Invalid question options'; end if;
      if jsonb_array_length(q->'options') not between 2 and 20
        then raise exception 'Choose 2 to 20 question options'; end if;
      for option in select * from jsonb_array_elements(q->'options') loop
        if not private.valid_definition_text(option,least(120,n::integer))
          or (option#>>'{}')<>btrim(option#>>'{}',private.form_spaces())
          or (option#>>'{}') ~ E'[\r\n]'
          then raise exception 'Invalid question option'; end if;
      end loop;
      if (select count(distinct value) from jsonb_array_elements(q->'options'))<>jsonb_array_length(q->'options')
        then raise exception 'Choose different question options'; end if;
    elsif q ? 'options' then raise exception 'Invalid options for a text or URL question';
    end if;
  end loop;
  if (select count(distinct value->>'id') from jsonb_array_elements(questions))<>jsonb_array_length(questions)
    then raise exception 'Choose different question identifiers'; end if;
  for c in select * from jsonb_array_elements(rubric) loop
    if jsonb_typeof(c) is distinct from 'object'
      or c-array['id','name','description','levels']<>'{}'::jsonb
      or not private.valid_definition_text(c->'id',80)
      or (c->>'id') !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
      or c->>'id' in ('constructor','prototype')
      or not private.valid_definition_text(c->'name',160)
      or not private.valid_definition_text(c->'description',1000)
      or jsonb_typeof(c->'levels') is distinct from 'array'
      then raise exception 'Invalid rubric criterion'; end if;
    if jsonb_array_length(c->'levels')<>4 then raise exception 'Define all four assessment levels'; end if;
    for level in select * from jsonb_array_elements(c->'levels') loop
      if jsonb_typeof(level) is distinct from 'object'
        or level-array['value','label','description']<>'{}'::jsonb
        or jsonb_typeof(level->'value') is distinct from 'string'
        or level->>'value' not in ('1','2','3','4')
        or not private.valid_definition_text(level->'label',120)
        or not private.valid_definition_text(level->'description',1000)
        then raise exception 'Invalid assessment level'; end if;
    end loop;
    if (select count(distinct value->>'value') from jsonb_array_elements(c->'levels'))<>4
      then raise exception 'Choose different assessment levels'; end if;
  end loop;
  if (select count(distinct value->>'id') from jsonb_array_elements(rubric))<>jsonb_array_length(rubric)
    then raise exception 'Choose different criterion identifiers'; end if;
end $$;

create or replace function public.save_cycle(p_organization_id uuid, p_id uuid, p_revision integer, p_data jsonb) returns public.cycles
language plpgsql security definer set search_path='' as $$
declare c public.cycles; includes_definitions boolean;
begin
  perform 1 from public.organizations where id=p_organization_id for share;
  if not private.is_staff(p_organization_id,true) then raise exception 'Cycle unavailable'; end if;
  if p_revision is null or p_revision<0 then raise exception 'Invalid revision'; end if;
  if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Invalid cycle fields'; end if;
  perform private.validate_cycle_metadata(p_data-array['form_definition','rubric']);
  includes_definitions:=p_data ?| array['form_definition','rubric'];
  if includes_definitions then
    perform private.validate_cycle_definitions(p_data->'form_definition',p_data->'rubric');
  end if;
  if p_id is null then
    if p_revision<>0 then raise exception 'Invalid revision'; end if;
    insert into public.cycles(organization_id,slug,title,state,deadline,timezone,eligibility,subteams,form_definition)
      values(p_organization_id,p_data->>'slug',p_data->>'title','draft',(p_data->>'deadline')::timestamptz,p_data->>'timezone',p_data->>'eligibility',p_data->'subteams',coalesce(p_data->'form_definition','[]')) returning * into c;
    insert into public.cycle_rubrics(cycle_id,definition) values(c.id,coalesce(p_data->'rubric','[]'));
  else
    select * into c from public.cycles where id=p_id and organization_id=p_organization_id for update;
    if not found then raise exception 'Cycle unavailable'; end if;
    if c.revision<>p_revision then raise exception 'Revision conflict: reload the saved version'; end if;
    if c.state<>'draft' then raise exception 'Published cycle configuration is frozen'; end if;
    update public.cycles set slug=p_data->>'slug',title=p_data->>'title',deadline=(p_data->>'deadline')::timestamptz,
      timezone=p_data->>'timezone',eligibility=p_data->>'eligibility',subteams=p_data->'subteams',
      form_definition=coalesce(p_data->'form_definition',c.form_definition),revision=revision+1 where id=c.id returning * into c;
    if includes_definitions then
      insert into public.cycle_rubrics(cycle_id,definition) values(c.id,p_data->'rubric')
        on conflict(cycle_id) do update set definition=excluded.definition;
    end if;
  end if;
  return c;
exception when unique_violation then raise exception 'Choose a unique cycle slug within this organization';
end $$;

create function public.publish_cycle(p_id uuid, p_revision integer) returns public.cycles
language plpgsql security definer set search_path='' as $$
declare c public.cycles; org uuid;
begin
  select organization_id into org from public.cycles where id=p_id;
  perform 1 from public.organizations where id=org for share;
  if not private.is_staff(org,true) then raise exception 'Cycle unavailable'; end if;
  select * into c from public.cycles where id=p_id for update;
  if not found then raise exception 'Cycle unavailable'; end if;
  if p_revision is null or p_revision<0 then raise exception 'Invalid revision'; end if;
  if c.revision<>p_revision then raise exception 'Revision conflict: reload the saved version'; end if;
  if c.state<>'draft' then raise exception 'Only a draft can be published'; end if;
  update public.cycles set state='open',revision=revision+1 where id=c.id returning * into c;
  return c;
end $$;

create or replace function private.freeze_cycle() returns trigger language plpgsql set search_path='' as $$
declare rubric jsonb;
begin
  if old.state='archived' and new is distinct from old then raise exception 'Archived cycle is immutable'; end if;
  if old.state<>'draft' and (new.form_definition<>old.form_definition or new.subteams<>old.subteams or new.required_review_count<>old.required_review_count or new.organization_id<>old.organization_id or new.slug<>old.slug or new.title<>old.title or new.eligibility<>old.eligibility or new.timezone<>old.timezone or new.deadline<old.deadline or new.state='draft') then
    raise exception 'Published cycle configuration is frozen';
  end if;
  if old.state='closed' and new.state not in ('closed','archived') then raise exception 'Invalid cycle transition'; end if;
  if old.state='draft' and new.state<>'draft' then
    if new.state<>'open' then raise exception 'Invalid cycle transition'; end if;
    if new.required_review_count<>2 then raise exception 'Two independent reviews required'; end if;
    perform private.validate_cycle_metadata(to_jsonb(new)-array['id','organization_id','state','revision','form_definition','required_review_count']);
    select definition into rubric from public.cycle_rubrics where cycle_id=new.id;
    if rubric is null then raise exception 'Complete the reviewer rubric before publishing'; end if;
    perform private.validate_cycle_definitions(new.form_definition,rubric);
    if jsonb_array_length(new.form_definition)=0 or jsonb_array_length(rubric)=0
      then raise exception 'Complete at least one question and one rubric criterion before publishing'; end if;
  end if;
  return new;
end $$;

create or replace function private.freeze_rubric() returns trigger language plpgsql set search_path='' as $$
declare cycle_state text;
begin
  if tg_op='UPDATE' and new.cycle_id<>old.cycle_id then raise exception 'Rubric cycle is immutable'; end if;
  select state into cycle_state from public.cycles where id=old.cycle_id for share;
  if cycle_state<>'draft' then raise exception 'Published rubric is frozen'; end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;

revoke all on function private.form_length(text),private.form_spaces(),private.valid_definition_text(jsonb,integer,boolean),private.validate_cycle_definitions(jsonb,jsonb) from public,anon,authenticated;
revoke all on function public.publish_cycle(uuid,integer) from public,anon,authenticated;
grant execute on function public.publish_cycle(uuid,integer) to authenticated;

-- Keep draft payloads large enough for all configured fields at their limits.
create or replace function private.validate_application(c public.cycles, d jsonb, complete boolean) returns void
language plpgsql set search_path='' as $$
declare q jsonb; v jsonb; p text; n integer; text_value text;
begin
  if jsonb_typeof(d) is distinct from 'object' or pg_column_size(d)>512000 or not d ?& array['preferred_name','graduation_year','major','preferences','answers'] or (d - array['preferred_name','graduation_year','major','preferences','answers'])<>'{}'::jsonb then raise exception 'Invalid application fields'; end if;
  if jsonb_typeof(d->'preferred_name')<>'string' or private.form_length(d->>'preferred_name')>100 or jsonb_typeof(d->'major')<>'string' or private.form_length(d->>'major')>120 or jsonb_typeof(d->'graduation_year')<>'string' or private.form_length(d->>'graduation_year')>4 then raise exception 'Invalid personal details'; end if;
  if jsonb_typeof(d->'preferences')<>'array' or jsonb_array_length(d->'preferences')>3 or jsonb_typeof(d->'answers')<>'object' then raise exception 'Invalid interests or answers'; end if;
  if complete and (btrim(d->>'preferred_name',private.form_spaces())='' or (d->>'graduation_year') !~ '^20[0-9]{2}$' or jsonb_array_length(d->'preferences')=0) then raise exception 'Complete your name, graduation year and first preference'; end if;
  if (select count(distinct value) from jsonb_array_elements_text(d->'preferences'))<>jsonb_array_length(d->'preferences') then raise exception 'Choose different subteam preferences'; end if;
  for p in select jsonb_array_elements_text(d->'preferences') loop
    if not exists(select 1 from jsonb_array_elements(c.subteams) s where s->>'id'=p) then raise exception 'Unknown subteam'; end if;
  end loop;
  for p in select jsonb_object_keys(d->'answers') loop
    if not exists(select 1 from jsonb_array_elements(c.form_definition) x where x->>'id'=p) then raise exception 'Unknown question'; end if;
  end loop;
  for q in select * from jsonb_array_elements(c.form_definition) loop
    v:=d->'answers'->(q->>'id'); n:=coalesce((q->>'limit')::numeric::integer,2000);
    if complete and (q->>'required')::boolean and (v is null or v='null'::jsonb or v='""'::jsonb or v='[]'::jsonb or (jsonb_typeof(v)='string' and btrim(v#>>'{}',private.form_spaces())='')) then raise exception 'Answer all required questions'; end if;
    if v is not null then
      if q->>'type'='multi_select' then
        if jsonb_typeof(v)<>'array' then raise exception 'Invalid selection'; end if;
        if exists (select 1 from jsonb_array_elements(v) x(value)
          where jsonb_typeof(value)<>'string' or not (q->'options') ? (value#>>'{}'))
          or (select count(distinct value) from jsonb_array_elements(v))<>jsonb_array_length(v)
          then raise exception 'Invalid selection'; end if;
      else
        text_value:=v#>>'{}';
        if jsonb_typeof(v)<>'string' or private.form_length(text_value)>n then raise exception 'Answer exceeds its limit'; end if;
        if q->>'type'='single_select' and v<>'""'::jsonb and not (q->'options') ? (v#>>'{}') then raise exception 'Invalid selection'; end if;
        if complete and q->>'type'='url' and text_value<>'' and (
          text_value<>translate(text_value,private.form_spaces()||chr(92),'') or text_value !~ '^https?://[^/?#]+([/?#].*)?$'
        ) then raise exception 'Use an http or https URL'; end if;
      end if;
    end if;
  end loop;
end $$;

create or replace function private.validate_review(rubric jsonb, d jsonb, complete boolean) returns void
language plpgsql set search_path='' as $$
declare c jsonb; v jsonb; k text;
begin
  if jsonb_typeof(d) is distinct from 'object' or not d ?& array['criteria','recommendation'] or (d-array['criteria','recommendation'])<>'{}'::jsonb or jsonb_typeof(d->'criteria')<>'object' or pg_column_size(d)>64000 then raise exception 'Invalid review'; end if;
  if (d->>'recommendation') not in ('','advance','discuss','do_not_advance') or jsonb_typeof(d->'recommendation')<>'string' then raise exception 'Invalid recommendation'; end if;
  if complete and d->>'recommendation'='' then raise exception 'Choose an overall recommendation'; end if;
  for k in select jsonb_object_keys(d->'criteria') loop
    if not exists(select 1 from jsonb_array_elements(rubric) x where x->>'id'=k) then raise exception 'Unknown criterion'; end if;
  end loop;
  for c in select * from jsonb_array_elements(rubric) loop
    v:=d->'criteria'->(c->>'id');
    if complete and (v is null or coalesce(v->>'level','')='' or private.form_length(btrim(coalesce(v->>'note',''),private.form_spaces()))<10) then raise exception 'Add an assessment and at least 10 characters of supporting evidence for each criterion'; end if;
    if v is not null and (jsonb_typeof(v)<>'object' or (v-array['level','note'])<>'{}'::jsonb or not v ?& array['level','note'] or jsonb_typeof(v->'level')<>'string' or (v->>'level') not in ('','1','2','3','4','not_enough_evidence') or jsonb_typeof(v->'note')<>'string' or private.form_length(v->>'note')>2000) then raise exception 'Invalid criterion assessment'; end if;
  end loop;
end $$;
