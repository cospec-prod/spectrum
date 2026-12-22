-- Spectrum Plus: the subscription that unlocks Unwind (dating and casual),
-- meeting new people in Connect, and Real (plans and events).
ALTER TABLE users ADD COLUMN plus_until INTEGER;   -- ms timestamp; NULL or past = no Plus
