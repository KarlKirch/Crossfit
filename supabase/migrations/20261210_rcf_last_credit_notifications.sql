-- Rõuge CrossFit: teade kliendi viimase treeningkrediidi kasutamisel.
-- Rakendatud Supabase projektis migratsioonina
-- enqueue_last_training_credit_push_and_email.
-- Telefoniteade kasutab olemasolevat wod_notifications + send-wod-notifications rada.
-- E-kirjad talletatakse eraldi outbox-i; emaili väljasaatmise töövoog
-- vajab sobivat ühendatud saatmisteenust.
CREATE TABLE IF NOT EXISTS private.wod_credit_email_outbox (
  transaction_id bigint PRIMARY KEY REFERENCES public.wod_credit_transactions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  queued_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  gmail_message_id text,
  processing_at timestamptz,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error text
);
ALTER TABLE private.wod_credit_email_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.wod_credit_email_outbox FROM PUBLIC, anon, authenticated;

ALTER TABLE public.wod_notifications DROP CONSTRAINT IF EXISTS wod_notifications_kind_check;
ALTER TABLE public.wod_notifications ADD CONSTRAINT wod_notifications_kind_check
  CHECK (kind IN (
    'training_reminder','waitlist_promoted','training_cancelled',
    'training_changed','training_details_changed','training_full',
    'trainer_announcement','announcement','registration_confirmed',
    'waitlist_joined','cash_booking','private_message','join_request',
    'join_decision','trainer_registration','credit_exhausted'
  ));

CREATE OR REPLACE FUNCTION private.wod_notify_last_credit_used()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_wallet integer;
BEGIN
  IF NEW.delta <> -1 OR NEW.trainer_id IS NOT NULL
     OR NEW.reason NOT LIKE 'Treening: %' THEN
    RETURN NEW;
  END IF;
  SELECT credits INTO v_wallet FROM public.wod_wallets
  WHERE user_id = NEW.user_id;
  IF v_wallet IS DISTINCT FROM 0 THEN RETURN NEW; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.wod_profiles p
    WHERE p.user_id = NEW.user_id
      AND p.role = 'client'
      AND p.approval_status = 'approved'
  ) THEN RETURN NEW; END IF;
  IF EXISTS (
    SELECT 1 FROM public.wod_user_packages pkg
    WHERE pkg.user_id = NEW.user_id AND pkg.status = 'active'
      AND (pkg.expires_at IS NULL OR pkg.expires_at >= now())
      AND (pkg.kind = 'unlimited' OR pkg.credits_remaining > 0)
  ) THEN RETURN NEW; END IF;

  INSERT INTO public.wod_notifications (
    user_id,training_id,kind,title,body,url,tag,dedupe_key,due_at
  ) VALUES (
    NEW.user_id,null,'credit_exhausted',
    'Treeningkrediit sai otsa',
    'Kasutasid ära oma viimase treeningkrediidi. Sul on nüüd 0 krediiti. Uue krediidi lisamiseks võta ühendust treeneriga.',
    'https://karlkirch.github.io/Crossfit/',
    'rcf-credit-zero-'||NEW.id,
    'rcf-credit-zero-transaction-'||NEW.id,
    now()
  ) ON CONFLICT (dedupe_key) DO NOTHING;

  INSERT INTO private.wod_credit_email_outbox (transaction_id,user_id)
  VALUES (NEW.id,NEW.user_id)
  ON CONFLICT (transaction_id) DO NOTHING;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS wod_last_credit_used_trg ON public.wod_credit_transactions;
CREATE TRIGGER wod_last_credit_used_trg
AFTER INSERT ON public.wod_credit_transactions
FOR EACH ROW EXECUTE FUNCTION private.wod_notify_last_credit_used();
