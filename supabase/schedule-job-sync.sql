-- Enable Cron and pg_net first. Store the site origin and token in Vault.
select cron.schedule('airjob-daily-sync','17 3 * * *',$daily$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name='airjob_origin') || '/internal/sync-jobs',
    headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer ' ||
      (select decrypted_secret from vault.decrypted_secrets where name='airjob_sync_token')),
    body := '{}'::jsonb,
    timeout_milliseconds := 15000
  );
$daily$);
