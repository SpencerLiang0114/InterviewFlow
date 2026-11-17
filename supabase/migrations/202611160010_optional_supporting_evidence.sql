-- Supporting evidence is optional: a submitted review only requires an
-- assessment level and an overall recommendation for each criterion.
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
    if complete and (v is null or coalesce(v->>'level','')='') then raise exception 'Add an assessment for each criterion'; end if;
    if v is not null and (jsonb_typeof(v)<>'object' or (v-array['level','note'])<>'{}'::jsonb or not v ?& array['level','note'] or jsonb_typeof(v->'level')<>'string' or (v->>'level') not in ('','1','2','3','4','not_enough_evidence') or jsonb_typeof(v->'note')<>'string' or private.form_length(v->>'note')>2000) then raise exception 'Invalid criterion assessment'; end if;
  end loop;
end $$;
