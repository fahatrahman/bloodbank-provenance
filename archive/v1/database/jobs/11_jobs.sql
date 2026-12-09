/* ======================================================================
   Blood Bank Provenance System - CSE464 Term Project
   File    : database/jobs/11_jobs.sql
   Purpose : Scheduled jobs.
   Run as  : BLOODBANK (called by database/install.sql)
   Creates :
     - JOB_EXPIRE_COMPONENTS  every hour: bags past expires_at -> EXPIRED.
       It runs pkg_blood_ops.expire_components under a SYSTEM context,
       so every expiry is logged like any other change ("who" = SYSTEM,
       action EXPIRE_COMPONENTS), and an expired RESERVED bag sends its
       request back to crossmatching (TRG_BAG_WITHDRAWN).
   ====================================================================== */

PROMPT --- 11: scheduled jobs

BEGIN
    FOR j IN (SELECT job_name FROM user_scheduler_jobs WHERE job_name = 'JOB_EXPIRE_COMPONENTS') LOOP
        DBMS_SCHEDULER.DROP_JOB(j.job_name, force => TRUE);
    END LOOP;

    DBMS_SCHEDULER.CREATE_JOB(
        job_name        => 'JOB_EXPIRE_COMPONENTS',
        job_type        => 'PLSQL_BLOCK',
        job_action      => 'BEGIN pkg_blood_ops.expire_components; COMMIT; END;',
        start_date      => SYSTIMESTAMP,
        repeat_interval => 'FREQ=HOURLY; BYMINUTE=0',
        enabled         => TRUE,
        comments        => 'Marks bags past their expiry date as EXPIRED (logged as SYSTEM)');
END;
/
