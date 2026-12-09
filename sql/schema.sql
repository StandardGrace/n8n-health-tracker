-- n8n-health-tracker: database setup
-- Run once against an empty database, e.g.:
--   docker exec -i health-db psql -U health -d health < sql/schema.sql
--
-- Design rule: tables hold raw readings; anything worked out from them
-- (categories, daily averages, kilograms) is calculated in queries and views.

------------------------------------------------------------------ food
CREATE TABLE food_log (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  eaten_at            timestamptz NOT NULL,                 -- photo's EXIF time, the upload time, or the time picked on the manual form
  time_source         text NOT NULL CHECK (time_source IN ('photo', 'upload', 'manual')),
  uploaded_at         timestamptz NOT NULL DEFAULT now(),
  photo_path          text,
  photo_hash          text,                                 -- fingerprint of the uploaded file, for duplicate checks
  latitude            double precision,                     -- from the photo's GPS data, if any
  longitude           double precision,
  user_note           text,                                 -- what you typed; outranks the model
  description_source  text CHECK (description_source IN ('user', 'model')),
  food_name           text,
  entry_type          text CHECK (entry_type IN ('meal', 'snack', 'drink')),
  items               jsonb,                                -- per-item breakdown from the model
  calories_kcal       integer,
  carbs_g             numeric(6,1),
  fibre_g             numeric(6,1),
  sugars_g            numeric(6,1),
  protein_g           numeric(6,1),
  fat_g               numeric(6,1),
  sat_fat_g           numeric(6,1),
  cholesterol_mg      integer,
  sodium_mg           integer,
  status              text NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'ok', 'check', 'failed')),
  check_reason        text,
  model               text
);
CREATE INDEX food_log_eaten_at_idx ON food_log (eaten_at);
CREATE INDEX food_log_photo_hash_idx ON food_log (photo_hash);

------------------------------------------------------------------ blood pressure
CREATE TABLE bp_readings (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  taken_at       timestamptz NOT NULL,
  time_source    text NOT NULL CHECK (time_source IN ('photo', 'upload')),
  systolic       integer,                                    -- empty while pending, or if unreadable
  diastolic      integer,
  pulse          integer,
  status         text NOT NULL CHECK (status IN ('pending', 'ok', 'check', 'failed')),
  notes          text,
  photo_path     text,
  photo_hash     text,
  original_name  text,
  model          text,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bp_readings_taken_at_idx ON bp_readings (taken_at);
CREATE INDEX bp_readings_photo_hash_idx ON bp_readings (photo_hash);

-- WHO/ISH category. When systolic and diastolic fall in different bands, the higher band wins.
CREATE FUNCTION bp_category(sys integer, dia integer) RETURNS text
LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT (ARRAY['Optimal', 'Normal', 'High normal', 'Mild hypertension',
                'Moderate hypertension', 'Severe hypertension'])[1 + greatest(
    CASE WHEN sys < 120 THEN 0 WHEN sys < 130 THEN 1 WHEN sys < 140 THEN 2
         WHEN sys < 160 THEN 3 WHEN sys < 180 THEN 4 ELSE 5 END,
    CASE WHEN dia < 80 THEN 0 WHEN dia < 85 THEN 1 WHEN dia < 90 THEN 2
         WHEN dia < 100 THEN 3 WHEN dia < 110 THEN 4 ELSE 5 END)]
$$;

-- Daily averages. Rules: 3 or more readings in a day, drop the first and average
-- the rest; fewer than 3, average them and flag the day. Only 'ok' readings count.
-- Change the time zone below to your own.
CREATE VIEW bp_daily AS
WITH numbered AS (
  SELECT r.*,
         (taken_at AT TIME ZONE 'America/Toronto')::date AS day,
         row_number() OVER w AS n,
         count(*)     OVER (PARTITION BY (taken_at AT TIME ZONE 'America/Toronto')::date) AS total
  FROM bp_readings r
  WINDOW w AS (PARTITION BY (taken_at AT TIME ZONE 'America/Toronto')::date ORDER BY taken_at)
),
candidates AS (
  SELECT *,
         (status = 'ok' AND systolic IS NOT NULL AND diastolic IS NOT NULL AND pulse IS NOT NULL) AS usable
  FROM numbered
  WHERE NOT (total >= 3 AND n = 1)          -- 3+ readings: drop the first
),
daily AS (
  SELECT day,
         max(total)                                    AS total,
         count(*)                                      AS candidates,
         count(*) FILTER (WHERE usable)                AS used,
         round(avg(systolic)  FILTER (WHERE usable))::int AS systolic,
         round(avg(diastolic) FILTER (WHERE usable))::int AS diastolic,
         round(avg(pulse)     FILTER (WHERE usable))::int AS pulse
  FROM candidates
  GROUP BY day
)
SELECT day,
       systolic,
       diastolic,
       pulse,
       bp_category(systolic, diastolic)                AS category,
       used                                            AS readings_used,
       (used < 2 OR total <> 3 OR candidates > used)   AS flagged,
       concat_ws('; ',
         CASE WHEN total >= 3 THEN total || ' readings, first dropped'
              ELSE 'Only ' || total || CASE WHEN total = 1 THEN ' reading' ELSE ' readings' END || ', none dropped' END,
         CASE WHEN candidates > used THEN (candidates - used) || ' marked check left out' END
       )                                               AS notes
FROM daily
WHERE used > 0;

------------------------------------------------------------------ glucose
CREATE TABLE glucose_readings (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  measured_at  timestamptz NOT NULL UNIQUE,                 -- one reading per moment: blocks duplicate imports
  mmol_l       numeric(4,1) NOT NULL CHECK (mmol_l > 0 AND mmol_l < 40),
  imported_at  timestamptz NOT NULL DEFAULT now()
);

------------------------------------------------------------------ weight
CREATE TABLE weight_readings (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  measured_at  timestamptz NOT NULL DEFAULT now(),
  weight_lb    numeric(5,1) NOT NULL CHECK (weight_lb BETWEEN 50 AND 600)
);
