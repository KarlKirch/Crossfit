-- Trainer-only read models: verified app + matching website attendance.
-- Guest e-mails are matched inside database and not returned to the browser.
-- Previous booking, financial and photograph tables remain unchanged.
CREATE OR REPLACE FUNCTION public.wod_coach_attendance_events_secure()
 RETURNS TABLE(user_id uuid, guest_key text, attendee_name text, training_id bigint, training_title text, starts_at timestamp with time zone, attendance_status text, source text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 WITH allowed AS (
   SELECT id,title,starts_at FROM public.wod_trainings t
   WHERE t.status='published' AND t.archived_at IS NULL
     AND t.created_by='783362cf-5a1c-4bc7-ac7c-76e011663bb7'::uuid
     AND lower(btrim(t.title)) LIKE 'crossfit%'
     AND t.starts_at >= now()-interval '365 days'
     AND t.starts_at+make_interval(mins=>greatest(0,t.duration_minutes))<=now()
 )
 SELECT r.user_id,NULL::text,COALESCE(NULLIF(btrim(p.display_name),''),'Kasutaja')::text,
        t.id,t.title,t.starts_at,a.status::text,'app'::text
 FROM allowed t JOIN public.wod_registrations r ON r.training_id=t.id AND r.status='confirmed'
 JOIN public.wod_attendance a ON a.registration_id=r.id AND a.status IN ('present','absent')
 LEFT JOIN public.wod_profiles p ON p.user_id=r.user_id
 WHERE (SELECT auth.uid()) IS NOT NULL AND NOT COALESCE((SELECT (auth.jwt()->>'is_anonymous')::boolean),true)
       AND (SELECT private.wod_is_active_user()) AND (SELECT private.wod_is_trainer())
 UNION ALL
 SELECT CASE WHEN p.role='client' AND p.approval_status='approved' THEN p.user_id ELSE NULL::uuid END,
        CASE WHEN p.role='client' AND p.approval_status='approved' THEN NULL::text ELSE md5(lower(btrim(g.email))) END,
        COALESCE(NULLIF(btrim(g.full_name),''),'Külaline')::text,
        t.id,t.title,t.starts_at,g.attendance_status::text,'website'::text
 FROM allowed t JOIN private.wod_guest_bookings g ON g.training_id=t.id
    AND g.status='confirmed' AND g.attendance_status IN ('present','absent')
 LEFT JOIN auth.users au ON lower(btrim(au.email))=lower(btrim(g.email))
 LEFT JOIN public.wod_profiles p ON p.user_id=au.id
 WHERE (SELECT auth.uid()) IS NOT NULL AND NOT COALESCE((SELECT (auth.jwt()->>'is_anonymous')::boolean),true)
       AND (SELECT private.wod_is_active_user()) AND (SELECT private.wod_is_trainer())
 ORDER BY 6 DESC,4 DESC
$function$;
REVOKE ALL ON FUNCTION public.wod_coach_attendance_events_secure() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.wod_coach_attendance_events_secure() TO authenticated;

CREATE OR REPLACE FUNCTION public.wod_attendance_summary(p_user_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE uid uuid:=coalesce(p_user_id,(SELECT auth.uid())); result jsonb;
BEGIN
 IF (SELECT auth.uid()) IS NULL
    OR coalesce((SELECT (auth.jwt()->>'is_anonymous')::boolean),true)
    OR NOT (SELECT private.wod_is_active_user()) THEN
   RAISE EXCEPTION 'Aktiivne CrossFiti konto on vajalik'; END IF;
 IF uid IS DISTINCT FROM (SELECT auth.uid())
    AND NOT (SELECT private.wod_is_trainer()) THEN
   RAISE EXCEPTION 'Teise kliendi statistikat ei tohi vaadata'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.wod_profiles p
   WHERE p.user_id=uid AND p.approval_status='approved') THEN
   RAISE EXCEPTION 'CrossFiti kasutajat ei leitud'; END IF;
 WITH all_events AS (
  SELECT r.training_id,t.starts_at,a.status::text AS status
  FROM public.wod_attendance a
  JOIN public.wod_registrations r ON r.id=a.registration_id
  JOIN public.wod_trainings t ON t.id=r.training_id
  WHERE r.user_id=uid AND r.status='confirmed'
    AND t.status='published' AND t.archived_at IS NULL
    AND t.created_by='783362cf-5a1c-4bc7-ac7c-76e011663bb7'::uuid
    AND lower(btrim(t.title)) LIKE 'crossfit%'
    AND t.starts_at+make_interval(mins=>greatest(0,t.duration_minutes))<=now()
  UNION ALL
  SELECT g.training_id,t.starts_at,g.attendance_status::text
  FROM private.wod_guest_bookings g
  JOIN public.wod_trainings t ON t.id=g.training_id
  JOIN auth.users u ON u.id=uid AND lower(btrim(g.email))=lower(btrim(u.email))
  WHERE g.status='confirmed' AND g.attendance_status IN ('present','absent')
    AND t.status='published' AND t.archived_at IS NULL
    AND t.created_by='783362cf-5a1c-4bc7-ac7c-76e011663bb7'::uuid
    AND lower(btrim(t.title)) LIKE 'crossfit%'
    AND t.starts_at+make_interval(mins=>greatest(0,t.duration_minutes))<=now()
 ),
 records AS (
  SELECT training_id,max(starts_at) AS starts_at,
    CASE WHEN bool_or(status='present') THEN 'present'
         WHEN bool_or(status='absent') THEN 'absent' ELSE 'unmarked' END AS status,
    max(starts_at) AT TIME ZONE 'Europe/Tallinn' AS local_started
  FROM all_events GROUP BY training_id
 ),
 weekly AS (
  SELECT (date_trunc('week',now() AT TIME ZONE 'Europe/Tallinn')
               -g.i*interval '7 days')::date AS week_start,
    coalesce((SELECT count(*) FROM records r WHERE r.status='present'
      AND date_trunc('week',r.local_started)::date =
        (date_trunc('week',now() AT TIME ZONE 'Europe/Tallinn')
          -g.i*interval '7 days')::date),0)::integer AS count
  FROM generate_series(0,51) g(i)
 )
 SELECT jsonb_build_object(
   'total',(SELECT count(*) FROM records WHERE status='present'),
   'month',(SELECT count(*) FROM records WHERE status='present'
     AND date_trunc('month',local_started)=date_trunc('month',now() AT TIME ZONE 'Europe/Tallinn')),
   'absent',(SELECT count(*) FROM records WHERE status='absent'),
   'marked',(SELECT count(*) FROM records WHERE status IN ('present','absent')),
   'last_attended',(SELECT max(starts_at) FROM records WHERE status='present'),
   'weeks',(SELECT coalesce(jsonb_agg(
     jsonb_build_object('week_start',week_start,'count',count)
      ORDER BY week_start),'[]'::jsonb) FROM weekly)
 ) INTO result;
 RETURN result;
END $function$;
REVOKE ALL ON FUNCTION public.wod_attendance_summary(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.wod_attendance_summary(uuid) TO authenticated;

-- Aggregate only action/day/count, retain at most 30 days.
CREATE TABLE IF NOT EXISTS private.wod_coach_usage_daily (
  day date NOT NULL,
  action text NOT NULL,
  clicks integer NOT NULL DEFAULT 0 CHECK (clicks >= 0),
  PRIMARY KEY(day,action)
);
ALTER TABLE private.wod_coach_usage_daily ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.wod_coach_usage_daily FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.wod_coach_track_use(p_action text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF (SELECT auth.uid()) IS NULL
    OR coalesce((SELECT (auth.jwt()->>'is_anonymous')::boolean),true)
    OR NOT (SELECT private.wod_is_active_user())
    OR NOT (SELECT private.wod_is_trainer()) THEN RETURN false; END IF;
 IF p_action IS NULL OR p_action NOT IN (
   'open_training','open_archive','open_trainings','open_clients','open_admin',
   'add_training','copy_training','edit_training','mark_present','mark_absent',
   'add_credit','open_client_card','send_announcement','open_notifications',
   'open_stats','open_usage','upload_photo','open_photo','open_wod_bank',
   'open_profile','change_registration','delete_training'
 ) THEN RETURN false; END IF;
 INSERT INTO private.wod_coach_usage_daily (day,action,clicks)
 VALUES ((now() AT TIME ZONE 'Europe/Tallinn')::date,p_action,1)
 ON CONFLICT(day,action) DO UPDATE SET clicks=private.wod_coach_usage_daily.clicks+1;
 RETURN true;
END
$function$;
REVOKE ALL ON FUNCTION public.wod_coach_track_use(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.wod_coach_track_use(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.wod_coach_usage_report_secure()
 RETURNS TABLE(action text, clicks_30d bigint, clicks_7d bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT a.action,sum(a.clicks)::bigint AS clicks_30d,
    sum(a.clicks) FILTER(WHERE a.day>=(now() AT TIME ZONE 'Europe/Tallinn')::date-6)::bigint AS clicks_7d
 FROM private.wod_coach_usage_daily a
 WHERE (SELECT auth.uid()) IS NOT NULL
       AND NOT coalesce((SELECT (auth.jwt()->>'is_anonymous')::boolean),true)
       AND (SELECT private.wod_is_active_user())
       AND (SELECT private.wod_is_trainer())
       AND a.day>=(now() AT TIME ZONE 'Europe/Tallinn')::date-29
 GROUP BY a.action ORDER BY clicks_30d DESC,a.action
$function$;
REVOKE ALL ON FUNCTION public.wod_coach_usage_report_secure() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.wod_coach_usage_report_secure() TO authenticated;

SELECT cron.schedule('rcf-coach-usage-retention','15 4 * * *',
  $$DELETE FROM private.wod_coach_usage_daily
    WHERE day < (now() AT TIME ZONE 'Europe/Tallinn')::date-29$$);
