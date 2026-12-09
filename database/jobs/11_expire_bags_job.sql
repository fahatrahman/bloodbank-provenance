/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/jobs/11_expire_bags_job.sql
   Purpose : Scheduled jobs.
   Run as  : BLOODBANK (called by database/install.sql)
   Creates :
     - JOB_EXPIRE_BAGS  every hour: bags past expires_at -> EXPIRED.
       It runs pkg_bank.expire_bags under a SYSTEM context, so every
       expiry is logged like any other change, and an expired RESERVED
       bag sends its request back to crossmatching (TRG_BAG_WITHDRAWN).
   ====================================================================== */

PROMPT --- 11: scheduled jobs

BEGIN
    FOR j IN (SELECT job_name FROM user_scheduler_jobs
              WHERE job_name IN ('JOB_EXPIRE_BAGS', 'JOB_EXPIRE_COMPONENTS')) LOOP
        DBMS_SCHEDULER.DROP_JOB(j.job_name, force => TRUE);
    END LOOP;

    DBMS_SCHEDULER.CREATE_JOB(
        job_name        => 'JOB_EXPIRE_BAGS',
        job_type        => 'PLSQL_BLOCK',
        job_action      => 'BEGIN pkg_bank.expire_bags; END;',
        start_date      => SYSTIMESTAMP,
        repeat_interval => 'FREQ=HOURLY; BYMINUTE=0',
        enabled         => TRUE,
        comments        => 'Marks bags past their use-by date as EXPIRED (logged as SYSTEM)');
END;
/
