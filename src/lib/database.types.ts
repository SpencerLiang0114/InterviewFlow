
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {

  "public": {
          Tables: {
            "application_workflow": {
                  Row: {
                    "application_id": string,"contributing_assignment_ids": (string)[],"contributing_review_ids": (string)[],"discussion_unlocked_at": string | null,"interview_waived": boolean,"organization_id": string,"stage": string
                  }
                  ComputedFields: never
                  Insert: {
                    "application_id": string,"contributing_assignment_ids"?: (string)[],"contributing_review_ids"?: (string)[],"discussion_unlocked_at"?: string | null,"interview_waived"?: boolean,"organization_id": string,"stage"?: string
                  }
                  Update: {
                    "application_id"?: string,"contributing_assignment_ids"?: (string)[],"contributing_review_ids"?: (string)[],"discussion_unlocked_at"?: string | null,"interview_waived"?: boolean,"organization_id"?: string,"stage"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "application_workflow_application_id_organization_id_fkey"
      columns: ["application_id","organization_id"]
isOneToOne: false
      referencedRelation: "applications"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"applications": {
                  Row: {
                    "applicant_id": string,"created_at": string,"cycle_id": string,"draft": NonNullable<Json>,"id": string,"lifecycle": string,"organization_id": string,"resume_id": string | null,"revision": number,"snapshot": Json | null,"submitted_at": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "applicant_id": string,"created_at"?: string,"cycle_id": string,"draft"?: NonNullable<Json>,"id"?: string,"lifecycle"?: string,"organization_id": string,"resume_id"?: string | null,"revision"?: number,"snapshot"?: Json | null,"submitted_at"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "applicant_id"?: string,"created_at"?: string,"cycle_id"?: string,"draft"?: NonNullable<Json>,"id"?: string,"lifecycle"?: string,"organization_id"?: string,"resume_id"?: string | null,"revision"?: number,"snapshot"?: Json | null,"submitted_at"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "applications_cycle_id_organization_id_fkey"
      columns: ["cycle_id","organization_id"]
isOneToOne: false
      referencedRelation: "cycles"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"audit_events": {
                  Row: {
                    "actor_id": string | null,"application_id": string | null,"created_at": string,"cycle_id": string | null,"details": Json | null,"entity_version": number | null,"event": string,"id": number,"organization_id": string,"reference": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"application_id"?: string | null,"created_at"?: string,"cycle_id"?: string | null,"details"?: Json | null,"entity_version"?: number | null,"event": string,"id"?: never,"organization_id": string,"reference"?: string
                  }
                  Update: {
                    "actor_id"?: string | null,"application_id"?: string | null,"created_at"?: string,"cycle_id"?: string | null,"details"?: Json | null,"entity_version"?: number | null,"event"?: string,"id"?: never,"organization_id"?: string,"reference"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_events_application_id_fkey"
      columns: ["application_id"]
isOneToOne: false
      referencedRelation: "applications"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "audit_events_cycle_id_fkey"
      columns: ["cycle_id"]
isOneToOne: false
      referencedRelation: "cycles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "audit_events_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"coding_questions": {
                  Row: {
                    "comparison": string,"driver_code": string,"examples": NonNullable<Json>,"id": string,"input_format": string,"languages": NonNullable<Json>,"organization_id": string,"output_format": string,"private_cases": NonNullable<Json>,"prompt": string,"revision": number,"starter_code": string,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "comparison"?: string,"driver_code"?: string,"examples": NonNullable<Json>,"id"?: string,"input_format": string,"languages": NonNullable<Json>,"organization_id": string,"output_format": string,"private_cases": NonNullable<Json>,"prompt": string,"revision"?: number,"starter_code"?: string,"title": string
                  }
                  Update: {
                    "comparison"?: string,"driver_code"?: string,"examples"?: NonNullable<Json>,"id"?: string,"input_format"?: string,"languages"?: NonNullable<Json>,"organization_id"?: string,"output_format"?: string,"private_cases"?: NonNullable<Json>,"prompt"?: string,"revision"?: number,"starter_code"?: string,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "coding_questions_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"cycle_rubrics": {
                  Row: {
                    "cycle_id": string,"definition": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "cycle_id": string,"definition": NonNullable<Json>
                  }
                  Update: {
                    "cycle_id"?: string,"definition"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "cycle_rubrics_cycle_id_fkey"
      columns: ["cycle_id"]
isOneToOne: true
      referencedRelation: "cycles"
      referencedColumns: ["id"]
    }
                  ]
                },"cycles": {
                  Row: {
                    "closed_at": string | null,"deadline": string,"eligibility": string,"form_definition": NonNullable<Json>,"id": string,"organization_id": string,"required_review_count": number,"revision": number,"slug": string,"state": string,"subteams": NonNullable<Json>,"timezone": string,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "closed_at"?: string | null,"deadline": string,"eligibility": string,"form_definition": NonNullable<Json>,"id"?: string,"organization_id": string,"required_review_count"?: number,"revision"?: number,"slug": string,"state": string,"subteams": NonNullable<Json>,"timezone"?: string,"title": string
                  }
                  Update: {
                    "closed_at"?: string | null,"deadline"?: string,"eligibility"?: string,"form_definition"?: NonNullable<Json>,"id"?: string,"organization_id"?: string,"required_review_count"?: number,"revision"?: number,"slug"?: string,"state"?: string,"subteams"?: NonNullable<Json>,"timezone"?: string,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "cycles_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"decision_email_exporters": {
                  Row: {
                    "cycle_id": string,"organization_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cycle_id": string,"organization_id": string,"user_id": string
                  }
                  Update: {
                    "cycle_id"?: string,"organization_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "decision_email_exporters_cycle_id_organization_id_fkey"
      columns: ["cycle_id","organization_id"]
isOneToOne: false
      referencedRelation: "cycles"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "decision_email_exporters_organization_id_user_id_fkey"
      columns: ["organization_id","user_id"]
isOneToOne: false
      referencedRelation: "memberships"
      referencedColumns: ["organization_id","user_id"]
    }
                  ]
                },"discussion_posts": {
                  Row: {
                    "application_id": string,"author_id": string,"author_name": string,"body": string,"created_at": string,"id": number,"organization_id": string,"request_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "application_id": string,"author_id": string,"author_name": string,"body": string,"created_at"?: string,"id"?: never,"organization_id": string,"request_id": string
                  }
                  Update: {
                    "application_id"?: string,"author_id"?: string,"author_name"?: string,"body"?: string,"created_at"?: string,"id"?: never,"organization_id"?: string,"request_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "discussion_posts_application_id_organization_id_fkey"
      columns: ["application_id","organization_id"]
isOneToOne: false
      referencedRelation: "applications"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "discussion_posts_organization_id_author_id_fkey"
      columns: ["organization_id","author_id"]
isOneToOne: false
      referencedRelation: "memberships"
      referencedColumns: ["organization_id","user_id"]
    }
                  ]
                },"draft_decisions": {
                  Row: {
                    "accepted_subteam": string | null,"applicant_message": string,"application_id": string,"internal_rationale": string,"outcome": string,"revision": number
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_subteam"?: string | null,"applicant_message": string,"application_id": string,"internal_rationale": string,"outcome": string,"revision": number
                  }
                  Update: {
                    "accepted_subteam"?: string | null,"applicant_message"?: string,"application_id"?: string,"internal_rationale"?: string,"outcome"?: string,"revision"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "draft_decisions_application_id_fkey"
      columns: ["application_id"]
isOneToOne: true
      referencedRelation: "applications"
      referencedColumns: ["id"]
    }
                  ]
                },"interview_assignments": {
                  Row: {
                    "application_id": string,"created_at": string,"id": string,"interviewer_id": string,"joined_at": string | null,"organization_id": string,"spoken_notes": NonNullable<Json>,"spoken_notes_revision": number,"spoken_questions": NonNullable<Json>,"spoken_questions_revision": number,"state": string,"submitted_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "application_id": string,"created_at"?: string,"id"?: string,"interviewer_id": string,"joined_at"?: string | null,"organization_id": string,"spoken_notes"?: NonNullable<Json>,"spoken_notes_revision"?: number,"spoken_questions"?: NonNullable<Json>,"spoken_questions_revision"?: number,"state"?: string,"submitted_at"?: string | null
                  }
                  Update: {
                    "application_id"?: string,"created_at"?: string,"id"?: string,"interviewer_id"?: string,"joined_at"?: string | null,"organization_id"?: string,"spoken_notes"?: NonNullable<Json>,"spoken_notes_revision"?: number,"spoken_questions"?: NonNullable<Json>,"spoken_questions_revision"?: number,"state"?: string,"submitted_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "interview_assignments_application_id_organization_id_fkey"
      columns: ["application_id","organization_id"]
isOneToOne: false
      referencedRelation: "applications"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "interview_assignments_organization_id_interviewer_id_fkey"
      columns: ["organization_id","interviewer_id"]
isOneToOne: false
      referencedRelation: "memberships"
      referencedColumns: ["organization_id","user_id"]
    }
                  ]
                },"interview_coding_questions": {
                  Row: {
                    "added_at": string,"assignment_id": string,"comparison": string,"driver_code": string,"examples": NonNullable<Json>,"input_format": string,"languages": NonNullable<Json>,"output_format": string,"private_cases": NonNullable<Json>,"prompt": string,"question_id": string,"question_revision": number,"released_at": string | null,"starter_code": string,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "added_at"?: string,"assignment_id": string,"comparison"?: string,"driver_code"?: string,"examples": NonNullable<Json>,"input_format": string,"languages": NonNullable<Json>,"output_format": string,"private_cases": NonNullable<Json>,"prompt": string,"question_id": string,"question_revision": number,"released_at"?: string | null,"starter_code"?: string,"title": string
                  }
                  Update: {
                    "added_at"?: string,"assignment_id"?: string,"comparison"?: string,"driver_code"?: string,"examples"?: NonNullable<Json>,"input_format"?: string,"languages"?: NonNullable<Json>,"output_format"?: string,"private_cases"?: NonNullable<Json>,"prompt"?: string,"question_id"?: string,"question_revision"?: number,"released_at"?: string | null,"starter_code"?: string,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "interview_coding_questions_assignment_id_fkey"
      columns: ["assignment_id"]
isOneToOne: false
      referencedRelation: "interview_assignments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "interview_coding_questions_question_id_fkey"
      columns: ["question_id"]
isOneToOne: false
      referencedRelation: "coding_questions"
      referencedColumns: ["id"]
    }
                  ]
                },"interview_evaluations": {
                  Row: {
                    "assignment_id": string,"author_name": string | null,"content": NonNullable<Json>,"revision": number,"spoken_notes": NonNullable<Json>,"spoken_questions": NonNullable<Json>,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assignment_id": string,"author_name"?: string | null,"content": NonNullable<Json>,"revision": number,"spoken_notes"?: NonNullable<Json>,"spoken_questions"?: NonNullable<Json>,"status": string,"updated_at": string
                  }
                  Update: {
                    "assignment_id"?: string,"author_name"?: string | null,"content"?: NonNullable<Json>,"revision"?: number,"spoken_notes"?: NonNullable<Json>,"spoken_questions"?: NonNullable<Json>,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "interview_evaluations_assignment_id_fkey"
      columns: ["assignment_id"]
isOneToOne: true
      referencedRelation: "interview_assignments"
      referencedColumns: ["id"]
    }
                  ]
                },"interview_rubrics": {
                  Row: {
                    "cycle_id": string,"definition": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "cycle_id": string,"definition": NonNullable<Json>
                  }
                  Update: {
                    "cycle_id"?: string,"definition"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "interview_rubrics_cycle_id_fkey"
      columns: ["cycle_id"]
isOneToOne: true
      referencedRelation: "cycles"
      referencedColumns: ["id"]
    }
                  ]
                },"memberships": {
                  Row: {
                    "active": boolean,"display_name": string,"organization_id": string,"revision": number,"role": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"display_name": string,"organization_id": string,"revision"?: number,"role": string,"user_id": string
                  }
                  Update: {
                    "active"?: boolean,"display_name"?: string,"organization_id"?: string,"revision"?: number,"role"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "memberships_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"organizations": {
                  Row: {
                    "contact_email": string,"description": string,"id": string,"name": string,"revision": number,"slug": string
                  }
                  ComputedFields: never
                  Insert: {
                    "contact_email": string,"description": string,"id"?: string,"name": string,"revision"?: number,"slug": string
                  }
                  Update: {
                    "contact_email"?: string,"description"?: string,"id"?: string,"name"?: string,"revision"?: number,"slug"?: string
                  }
                  Relationships: [

                  ]
                },"outbox_events": {
                  Row: {
                    "accepted_at": string | null,"application_id": string | null,"attempt_count": number,"created_at": string,"decision_version": number | null,"deduplication_key": string,"dispatch_started_at": string | null,"failure_summary": string | null,"id": string,"invitation_id": string | null,"kind": string,"lease_expires_at": string | null,"lease_token": string | null,"next_attempt_at": string | null,"provider_email_id": string | null,"recipient": string,"status": string,"uncertain_since": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"application_id"?: string | null,"attempt_count"?: number,"created_at"?: string,"decision_version"?: number | null,"deduplication_key": string,"dispatch_started_at"?: string | null,"failure_summary"?: string | null,"id"?: string,"invitation_id"?: string | null,"kind": string,"lease_expires_at"?: string | null,"lease_token"?: string | null,"next_attempt_at"?: string | null,"provider_email_id"?: string | null,"recipient": string,"status"?: string,"uncertain_since"?: string | null
                  }
                  Update: {
                    "accepted_at"?: string | null,"application_id"?: string | null,"attempt_count"?: number,"created_at"?: string,"decision_version"?: number | null,"deduplication_key"?: string,"dispatch_started_at"?: string | null,"failure_summary"?: string | null,"id"?: string,"invitation_id"?: string | null,"kind"?: string,"lease_expires_at"?: string | null,"lease_token"?: string | null,"next_attempt_at"?: string | null,"provider_email_id"?: string | null,"recipient"?: string,"status"?: string,"uncertain_since"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "outbox_events_application_id_decision_version_fkey"
      columns: ["application_id","decision_version"]
isOneToOne: true
      referencedRelation: "published_decisions"
      referencedColumns: ["application_id","version"]
    },{
      foreignKeyName: "outbox_events_application_id_fkey"
      columns: ["application_id"]
isOneToOne: false
      referencedRelation: "applications"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "outbox_events_invitation_id_fkey"
      columns: ["invitation_id"]
isOneToOne: false
      referencedRelation: "staff_invitations"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "id": string,"preferred_name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id": string,"preferred_name"?: string
                  }
                  Update: {
                    "id"?: string,"preferred_name"?: string
                  }
                  Relationships: [

                  ]
                },"published_decisions": {
                  Row: {
                    "accepted_subteam": string | null,"applicant_message": string,"application_id": string,"draft_revision": number,"outcome": string,"published_at": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_subteam"?: string | null,"applicant_message": string,"application_id": string,"draft_revision": number,"outcome": string,"published_at"?: string,"version": number
                  }
                  Update: {
                    "accepted_subteam"?: string | null,"applicant_message"?: string,"application_id"?: string,"draft_revision"?: number,"outcome"?: string,"published_at"?: string,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "published_decisions_application_id_fkey"
      columns: ["application_id"]
isOneToOne: false
      referencedRelation: "applications"
      referencedColumns: ["id"]
    }
                  ]
                },"review_assignments": {
                  Row: {
                    "application_id": string,"completed_at": string | null,"created_at": string,"id": string,"kind": string,"organization_id": string,"reviewer_id": string,"state": string
                  }
                  ComputedFields: never
                  Insert: {
                    "application_id": string,"completed_at"?: string | null,"created_at"?: string,"id"?: string,"kind"?: string,"organization_id": string,"reviewer_id": string,"state"?: string
                  }
                  Update: {
                    "application_id"?: string,"completed_at"?: string | null,"created_at"?: string,"id"?: string,"kind"?: string,"organization_id"?: string,"reviewer_id"?: string,"state"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "review_assignments_application_id_organization_id_fkey"
      columns: ["application_id","organization_id"]
isOneToOne: false
      referencedRelation: "applications"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "review_assignments_organization_id_reviewer_id_fkey"
      columns: ["organization_id","reviewer_id"]
isOneToOne: false
      referencedRelation: "memberships"
      referencedColumns: ["organization_id","user_id"]
    }
                  ]
                },"reviews": {
                  Row: {
                    "application_id": string,"assignment_id": string,"author_name": string | null,"content": NonNullable<Json>,"id": string,"organization_id": string,"reviewer_id": string,"revision": number,"status": string,"submitted_at": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "application_id": string,"assignment_id": string,"author_name"?: string | null,"content"?: NonNullable<Json>,"id"?: string,"organization_id": string,"reviewer_id": string,"revision"?: number,"status"?: string,"submitted_at"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "application_id"?: string,"assignment_id"?: string,"author_name"?: string | null,"content"?: NonNullable<Json>,"id"?: string,"organization_id"?: string,"reviewer_id"?: string,"revision"?: number,"status"?: string,"submitted_at"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "reviews_assignment_id_application_id_organization_id_revie_fkey"
      columns: ["assignment_id","application_id","organization_id","reviewer_id"]
isOneToOne: false
      referencedRelation: "review_assignments"
      referencedColumns: ["id","application_id","organization_id","reviewer_id"]
    }
                  ]
                },"staff_invitations": {
                  Row: {
                    "accepted_at": string | null,"created_at": string,"email": string,"expires_at": string,"id": string,"organization_id": string,"revoked_at": string | null,"role": string,"token_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"created_at"?: string,"email": string,"expires_at"?: string,"id"?: string,"organization_id": string,"revoked_at"?: string | null,"role": string,"token_hash": string
                  }
                  Update: {
                    "accepted_at"?: string | null,"created_at"?: string,"email"?: string,"expires_at"?: string,"id"?: string,"organization_id"?: string,"revoked_at"?: string | null,"role"?: string,"token_hash"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_invitations_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "accept_staff_invitation":
{ Args: { "p_invitation_id": string,"p_token": string }; Returns: string
                           },
"activity_timeline":
{ Args: { "p_application_id"?: string,"p_org_id": string,"p_page"?: number }; Returns: {
              "actor": string,"entity_id": string,"entity_name": string,"entity_type": string,"entity_version": number,"event": string,"occurred_at": string,"reference": string
            }[]
                           },
"assign_coding_question":
{ Args: { "p_assignment_id": string,"p_new_question"?: Json,"p_question_id"?: string,"p_revision"?: number }; Returns: string
                           },
"assign_interview":
{ Args: { "p_application_id": string,"p_interviewer_id": string,"p_rubric"?: Json }; Returns: string
                           },
"claim_outbox_event":
{ Args: Record<PropertyKey, never>; Returns: {
              "id": string,"lease_token": string
            }[]
                           },
"close_interview":
{ Args: { "p_assignment_id": string,"p_state": string }; Returns: string
                           },
"close_screening_assignment":
{ Args: { "p_assignment_id": string,"p_state": string }; Returns: string
                           },
"coding_submission_neighbors":
{ Args: { "p_id": string }; Returns: {
              "newer": string,"older": string
            }[]
                           },
"commit_screening_assignments":
{ Args: { "p_application_ids": (string)[],"p_assignments": Json,"p_cycle_id": string,"p_org_id": string,"p_version": string }; Returns: number
                           },
"complete_interview":
{ Args: { "p_application_id": string }; Returns: undefined
                           },
"create_staff_invitation":
{ Args: { "p_email": string,"p_organization_id": string,"p_role": string }; Returns: {
              "invitation_id": string,"token": string
            }[]
                           },
"export_decision_emails":
{ Args: { "p_cycle_id": string,"p_org_id": string,"p_outcome": string }; Returns: Json
                           },
"finish_outbox_delivery":
{ Args: { "p_id": string,"p_lease_token": string,"p_provider_email_id"?: string,"p_result": string }; Returns: string
                           },
"join_interview_room":
{ Args: { "p_application_id": string }; Returns: string
                           },
"list_notification_status":
{ Args: { "p_cycle_id"?: string,"p_org_id": string,"p_page"?: number }; Returns: {
              "can_retry": boolean,"decision_version": number,"failure_summary": string,"id": string,"kind": string,"recipient": string,"status": string
            }[]
                           },
"manage_cycle":
{ Args: { "p_deadline": string,"p_id": string,"p_revision": number,"p_state": string }; Returns: {
              "closed_at": string | null,
"deadline": string,
"eligibility": string,
"form_definition": NonNullable<Json>,
"id": string,
"organization_id": string,
"required_review_count": number,
"revision": number,
"slug": string,
"state": string,
"subteams": NonNullable<Json>,
"timezone": string,
"title": string
            }
                          SetofOptions: {
        from: "*"
        to: "cycles"
        isOneToOne: true
        isSetofReturn: false
      } },
"manage_membership":
{ Args: { "p_active": boolean,"p_organization_id": string,"p_revision": number,"p_role": string,"p_user_id": string }; Returns: {
              "active": boolean,
"display_name": string,
"organization_id": string,
"revision": number,
"role": string,
"user_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "memberships"
        isOneToOne: true
        isSetofReturn: false
      } },
"next_review_cycle":
{ Args: { "p_org_id": string }; Returns: string
                           },
"orphaned_application_resumes":
{ Args: Record<PropertyKey, never>; Returns: string[]
                           },
"own_coding_question":
{ Args: { "p_application_id": string }; Returns: {
              "assignment_id": string,"comparison": string,"driver_code": string,"examples": Json,"input_format": string,"languages": Json,"output_format": string,"prompt": string,"question_id": string,"question_revision": number,"starter_code": string,"title": string
            }[]
                           },
"own_interview_room":
{ Args: { "p_application_id": string }; Returns: string
                           },
"own_open_interviews":
{ Args: Record<PropertyKey, never>; Returns: {
              "application_id": string
            }[]
                           },
"own_published_decisions":
{ Args: { "p_application_id"?: string }; Returns: {
              "accepted_subteam": string,"applicant_message": string,"application_id": string,"outcome": string
            }[]
                           },
"post_discussion":
{ Args: { "p_application_id": string,"p_body": string,"p_request_id": string }; Returns: number
                           },
"prepare_outbox_delivery":
{ Args: { "p_id": string,"p_lease_token": string }; Returns: {
              "application_id": string,"invitation_id": string,"invitation_token": string,"kind": string,"recipient": string
            }[]
                           },
"preview_draft_decisions":
{ Args: { "p_accepted_subteam"?: string,"p_application_ids"?: (string)[],"p_cycle_id": string,"p_outcome"?: string }; Returns: Json
                           },
"preview_screening_assignments":
{ Args: { "p_application_ids": (string)[],"p_cycle_id": string,"p_org_id": string }; Returns: Json
                           },
"publish_cycle":
{ Args: { "p_id": string,"p_revision": number }; Returns: {
              "closed_at": string | null,
"deadline": string,
"eligibility": string,
"form_definition": NonNullable<Json>,
"id": string,
"organization_id": string,
"required_review_count": number,
"revision": number,
"slug": string,
"state": string,
"subteams": NonNullable<Json>,
"timezone": string,
"title": string
            }
                          SetofOptions: {
        from: "*"
        to: "cycles"
        isOneToOne: true
        isSetofReturn: false
      } },
"publish_decisions":
{ Args: { "p_cycle_id": string,"p_selection": Json }; Returns: number
                           },
"read_coding_run":
{ Args: { "p_assignment_id"?: string,"p_id"?: string,"p_language"?: string,"p_mode"?: string,"p_question_id"?: string }; Returns: {
              "assignment_id": string,"created_at": string,"id": string,"language": string,"mode": string,"question_id": string,"question_revision": number,"result": Json,"source": string,"status": string
            }[]
                           },
"record_resend_delivery":
{ Args: { "p_event_id": string,"p_occurred_at": string,"p_outcome": string,"p_provider_email_id": string }; Returns: undefined
                           },
"release_coding_question":
{ Args: { "p_assignment_id": string,"p_question_id": string }; Returns: string
                           },
"reserve_resume_upload":
{ Args: { "p_applicant_id": string,"p_id": string }; Returns: boolean
                           },
"retry_cycle_notification":
{ Args: { "p_cycle_id"?: string,"p_event_id": string,"p_org_id": string }; Returns: boolean
                           },
"retry_outbox_event":
{ Args: { "p_id": string }; Returns: boolean
                           },
"revoke_staff_invitation":
{ Args: { "p_invitation_id": string,"p_organization_id": string }; Returns: undefined
                           },
"save_application":
{ Args: { "p_data": Json,"p_id": string,"p_revision": number }; Returns: {
              "applicant_id": string,
"created_at": string,
"cycle_id": string,
"draft": NonNullable<Json>,
"id": string,
"lifecycle": string,
"organization_id": string,
"resume_id": string | null,
"revision": number,
"snapshot": Json | null,
"submitted_at": string | null,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "applications"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_coding_question":
{ Args: { "p_definition": Json,"p_org_id": string,"p_question_id"?: string,"p_revision"?: number }; Returns: string
                           },
"save_cycle":
{ Args: { "p_data": Json,"p_id": string,"p_organization_id": string,"p_revision": number }; Returns: {
              "closed_at": string | null,
"deadline": string,
"eligibility": string,
"form_definition": NonNullable<Json>,
"id": string,
"organization_id": string,
"required_review_count": number,
"revision": number,
"slug": string,
"state": string,
"subteams": NonNullable<Json>,
"timezone": string,
"title": string
            }
                          SetofOptions: {
        from: "*"
        to: "cycles"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_draft_decision":
{ Args: { "p_accepted_subteam"?: string,"p_applicant_message": string,"p_application_id": string,"p_internal_rationale": string,"p_outcome": string,"p_revision": number }; Returns: {
              "accepted_subteam": string | null,
"applicant_message": string,
"application_id": string,
"internal_rationale": string,
"outcome": string,
"revision": number
            }
                          SetofOptions: {
        from: "*"
        to: "draft_decisions"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_interview":
{ Args: { "p_assignment_id": string,"p_content": Json,"p_revision": number,"p_submit"?: boolean }; Returns: {
              "assignment_id": string,
"author_name": string | null,
"content": NonNullable<Json>,
"revision": number,
"spoken_notes": NonNullable<Json>,
"spoken_questions": NonNullable<Json>,
"status": string,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "interview_evaluations"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_interview_notes":
{ Args: { "p_assignment_id": string,"p_notes": Json,"p_questions_revision": number,"p_revision": number }; Returns: number
                           },
"save_interview_with_notes":
{ Args: { "p_assignment_id": string,"p_content": Json,"p_notes_revision": number,"p_revision": number,"p_submit": boolean }; Returns: {
              "assignment_id": string,
"author_name": string | null,
"content": NonNullable<Json>,
"revision": number,
"spoken_notes": NonNullable<Json>,
"spoken_questions": NonNullable<Json>,
"status": string,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "interview_evaluations"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_organization_profile":
{ Args: { "p_contact_email": string,"p_description": string,"p_id": string,"p_revision": number }; Returns: {
              "contact_email": string,
"description": string,
"id": string,
"name": string,
"revision": number,
"slug": string
            }
                          SetofOptions: {
        from: "*"
        to: "organizations"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_review":
{ Args: { "p_assignment_id": string,"p_content": Json,"p_revision": number,"p_submit"?: boolean }; Returns: {
              "application_id": string,
"assignment_id": string,
"author_name": string | null,
"content": NonNullable<Json>,
"id": string,
"organization_id": string,
"reviewer_id": string,
"revision": number,
"status": string,
"submitted_at": string | null,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "reviews"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_spoken_questions":
{ Args: { "p_assignment_id": string,"p_questions": Json,"p_revision": number }; Returns: number
                           },
"set_application_resume":
{ Args: { "p_applicant_id": string,"p_id": string,"p_resume_id"?: string }; Returns: undefined
                           },
"set_decision_email_exporter":
{ Args: { "p_cycle_id": string,"p_enabled": boolean,"p_org_id": string,"p_user_id": string }; Returns: undefined
                           },
"staff_queue":
{ Args: { "p_application_id"?: string,"p_cycle_id": string,"p_filters"?: Json,"p_my_reviews"?: boolean,"p_org_id": string,"p_page"?: number }; Returns: Json
                           },
"start_application":
{ Args: { "p_cycle_id": string }; Returns: string
                           },
"start_coding_run":
{ Args: { "p_assignment_id": string,"p_language"?: string,"p_mode": string,"p_question_id"?: string,"p_source": string }; Returns: string
                           },
"submit_application":
{ Args: { "p_id": string,"p_resume_id"?: string,"p_revision": number }; Returns: {
              "applicant_id": string,
"created_at": string,
"cycle_id": string,
"draft": NonNullable<Json>,
"id": string,
"lifecycle": string,
"organization_id": string,
"resume_id": string | null,
"revision": number,
"snapshot": Json | null,
"submitted_at": string | null,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "applications"
        isOneToOne: true
        isSetofReturn: false
      } },
"take_otp_rate_limit":
{ Args: { "p_email": string,"p_operation": string }; Returns: number
                           },
"waive_interview":
{ Args: { "p_application_id": string }; Returns: undefined
                           },
"withdraw_application":
{ Args: { "p_id": string }; Returns: undefined
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {

          }
        }
} as const
