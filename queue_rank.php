<?php
// How a group's queue is ranked, shared by group.php (the full queue) and
// index.php (the home-page carousel), so both always agree on the order.
// These are fixed pieces of SQL written by us, never user input, so it is
// safe to put them into a query string. They assume the votes table is
// joined as `v` and group_titles as `gt`.

// A title's score: the sum of its +1/-1 votes. COALESCE turns "no votes at
// all" (SUM of nothing = NULL) into 0, so unvoted titles still rank.
const QUEUE_SCORE_SQL = 'COALESCE(SUM(v.value), 0)';

// Highest score first; on a tie, whoever was added earliest wins.
const QUEUE_ORDER_SQL = 'score DESC, gt.added_at ASC';
