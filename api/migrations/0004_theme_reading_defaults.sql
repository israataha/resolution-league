-- Older clients always saved the quarterly reading preset. Preserve all personalized targets.
UPDATE leagues SET shared_goal = CASE duration
  WHEN 'annual' THEN 'Read 12 books this year'
  WHEN 'month' THEN 'Read 1 book this month'
END
WHERE mode = 'theme' AND theme_id = 'reading' AND duration IN ('annual', 'month')
  AND (shared_goal IS NULL OR shared_goal = 'Read 4 books this quarter');
