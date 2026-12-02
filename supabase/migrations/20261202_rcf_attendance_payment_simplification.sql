-- Osalejate kohaloleku kinnitamine on ühtlasi maksekinnitus.
-- Äpi registreerimisel kasutatud krediiti ega juba tasutud sularaha ei arvestata uuesti.
-- Võetud krediidi mahaarvamine on ühes transaktsioonis kohaloleku kandega.
CREATE OR REPLACE FUNCTION public.wod_mark_attendance(p_registration_id bigint,p_status text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $body$
DECLARE
  r public.wod_registrations%rowtype;
  t public.wod_trainings%rowtype;
  v_charged boolean := false;
BEGIN
  IF (SELECT auth.uid()) IS NULL
    OR COALESCE((SELECT (auth.jwt()->>'is_anonymous')::boolean),true)
    OR NOT (SELECT private.wod_is_active_user())
    OR NOT (SELECT private.wod_is_trainer()) THEN
    RAISE EXCEPTION 'Kohalolekut saab märkida ainult kinnitatud treener';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('present','absent','unmarked') THEN
    RAISE EXCEPTION 'Tundmatu kohaloleku olek';
  END IF;
  SELECT * INTO r FROM public.wod_registrations
  WHERE id=p_registration_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Registreeringut ei leitud'; END IF;
  SELECT * INTO t FROM public.wod_trainings WHERE id=r.training_id;
  IF NOT FOUND OR t.status<>'published' OR t.archived_at IS NOT NULL
    OR r.status<>'confirmed' THEN
    RAISE EXCEPTION 'Kohalolekut saab märkida vaid kehtivale registreeringule';
  END IF;
  IF t.starts_at + make_interval(mins=>t.duration_minutes)>now() THEN
    RAISE EXCEPTION 'Kohalolekut saab märkida pärast treeningu lõppu';
  END IF;

  IF p_status='present' THEN
    IF NOT COALESCE(r.credit_charged,false)
       AND r.package_instance_id IS NULL
       AND COALESCE(r.payment_status,'unpaid')='unpaid'
       AND COALESCE(r.payment_method,'cash') IN ('cash','credit')
       AND COALESCE(r.use_package_requested,false)=false THEN
      v_charged:=private.wod_charge_registration_credit(r.id);
      IF v_charged THEN
        UPDATE public.wod_registrations
        SET payment_method='credit',updated_at=now()
        WHERE id=r.id AND credit_charged=true
          AND payment_method IS DISTINCT FROM 'credit';
      ELSE
        UPDATE public.wod_registrations
        SET payment_method='cash',payment_status='paid',updated_at=now()
        WHERE id=r.id AND NOT COALESCE(credit_charged,false)
          AND payment_status='unpaid';
      END IF;
    END IF;
  END IF;

  IF p_status='unmarked' THEN
    DELETE FROM public.wod_attendance WHERE registration_id=r.id;
  ELSE
    INSERT INTO public.wod_attendance(registration_id,status,marked_by,marked_at)
    VALUES (r.id,p_status,(SELECT auth.uid()),now())
    ON CONFLICT (registration_id) DO UPDATE SET
      status=excluded.status,
      marked_by=excluded.marked_by,
      marked_at=excluded.marked_at;
  END IF;
  RETURN true;
END;
$body$;

-- Veebist tulnud külaliste makse muutub tasutuks samas toimingus.
-- Puudumise märkimine ega märke muutmine ei tühista juba tasutud makset.
CREATE OR REPLACE FUNCTION public.wod_guest_set_attendance_secure(p_booking_id bigint,p_status text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $body$
BEGIN
 IF COALESCE(current_setting('request.jwt.claims',true)::jsonb->>'role','')<>'service_role'
 THEN RAISE EXCEPTION 'Juurdepääs keelatud'; END IF;
 IF p_status IS NOT NULL AND p_status NOT IN ('present','absent')
 THEN RAISE EXCEPTION 'Vigane kohalolek'; END IF;
 UPDATE private.wod_guest_bookings
 SET attendance_status=p_status,
     payment_status=CASE WHEN p_status='present' THEN 'paid' ELSE payment_status END,
     updated_at=now()
 WHERE id=p_booking_id AND status='confirmed';
 RETURN FOUND;
END;
$body$;
