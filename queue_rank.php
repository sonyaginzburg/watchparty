<?php
// How a group's queue is ranked, shared by group.php (the full queue) and
// index.php (the home-page cards), so both always agree on the order. Below that,
// how votes are shown; home_visitor.php uses those functions too.
// These are fixed pieces of SQL written by us, never user input, so it is
// safe to put them into a query string. They assume the votes table is
// joined as `v` and group_titles as `gt`.

// A title's score: the sum of its +1/-1 votes. COALESCE turns "no votes at
// all" (SUM of nothing = NULL) into 0, so unvoted titles still rank.
const QUEUE_SCORE_SQL = 'COALESCE(SUM(v.value), 0)';

// Highest score first; on a tie, whoever was added earliest wins.
const QUEUE_ORDER_SQL = 'score DESC, gt.added_at ASC';

// What people see: how many voted up, how many voted down, and my own vote (1, -1
// or NULL). The ? is my user_id. In MySQL a true comparison is 1, so SUM counts them.
const QUEUE_COUNTS_SQL = 'COALESCE(SUM(v.value = 1), 0) AS ups,
            COALESCE(SUM(v.value = -1), 0) AS downs,
            MAX(CASE WHEN v.user_id = ? THEN v.value END) AS my_vote';

// Thumb icons, drawn inline (no image files, no icon library). The thumbs-down is
// the same path flipped upside down. currentColor means CSS sets the color;
// aria-hidden because there is always text or an aria-label that says the same.
function thumbIcon($direction) {
    $path = '<path d="M3 10h4v11H3z M7 10l4-7c1.5 0 2.5 1.2 2 2.8L12 10h7c1.2 0 2 1 1.8 2.2l-1.3 7c-.2 1-1 1.8-2 1.8H7z"/>';
    if ($direction === 'down') { $path = '<g transform="matrix(1 0 0 -1 0 24)">' . $path . '</g>'; }
    return '<svg class="vote-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"'
         . ' stroke-width="2" stroke-linejoin="round" aria-hidden="true" focusable="false">' . $path . '</svg>';
}

// Both counts, to read only (no buttons). $myVote (1, -1 or null) highlights my own.
function voteCounts($ups, $downs, $myVote = null) {
    $html = '<span class="vote-counts">';
    foreach ([['up', $ups, 1], ['down', $downs, -1]] as [$direction, $count, $value]) {
        $mine  = ($myVote !== null && (int) $myVote === $value);
        $html .= '<span class="vote-count vote-' . $direction . ($mine ? ' is-active' : '') . '">' . thumbIcon($direction)
               . '<span class="vote-number">' . (int) $count . '</span>'
               . '<span class="visually-hidden"> ' . $direction . ($mine ? ' (your vote)' : '') . '</span></span> ';
    }
    return $html . '</span>';
}
