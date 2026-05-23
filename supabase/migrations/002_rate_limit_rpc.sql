-- BL-011a: Postgres rate limit helper for Edge Functions

CREATE OR REPLACE FUNCTION increment_rate_limit(
  p_bucket_key TEXT,
  p_limit INT,
  p_window_ms BIGINT
) RETURNS INT
LANGUAGE plpgsql
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
  v_count INT;
BEGIN
  INSERT INTO rate_limit_buckets (bucket_key, count, window_start)
  VALUES (p_bucket_key, 1, v_now)
  ON CONFLICT (bucket_key) DO UPDATE
  SET
    count = CASE
      WHEN EXTRACT(EPOCH FROM (v_now - rate_limit_buckets.window_start)) * 1000 >= p_window_ms
        THEN 1
      ELSE rate_limit_buckets.count + 1
    END,
    window_start = CASE
      WHEN EXTRACT(EPOCH FROM (v_now - rate_limit_buckets.window_start)) * 1000 >= p_window_ms
        THEN v_now
      ELSE rate_limit_buckets.window_start
    END
  RETURNING count INTO v_count;

  IF v_count > p_limit THEN
    RAISE EXCEPTION 'rate_limit_exceeded';
  END IF;

  RETURN v_count;
END;
$$;
