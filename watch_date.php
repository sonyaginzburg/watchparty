<?php
// The date a group watched a title. Shared by group.php (the date field) and
// owner_action.php (which checks and saves it).

// The column is a TIMESTAMP, which can't hold anything older than 1970.
const WATCH_DATE_MIN = '1970-01-01';

// Today in New York as YYYY-MM-DD, whatever time zone the server's PHP is set to
// (XAMPP's default is Berlin, where it is already tomorrow in our evening).
// $now (seconds since 1970) is only given by the tests.
function watchDateToday($now = null) {
    $date = new DateTime('@' . ($now ?? time()));
    $date->setTimezone(new DateTimeZone('America/New_York'));
    return $date->format('Y-m-d');
}

// What is wrong with a submitted date, or null if it is fine. $value comes straight
// from the form, so it can be missing or anything at all.
function watchDateError($value) {
    $tooLateOrInvalid = 'Please choose today or a date in the past.';
    if (!is_string($value)) { return $tooLateOrInvalid; }

    // PHP turns February 30 into March 2, so check that the date comes back unchanged.
    $date = DateTime::createFromFormat('!Y-m-d', $value);
    if (!$date || $date->format('Y-m-d') !== $value) { return $tooLateOrInvalid; }

    // Dates written as YYYY-MM-DD compare correctly as plain text.
    if ($value > watchDateToday()) { return $tooLateOrInvalid; }
    if ($value < WATCH_DATE_MIN) { return 'Please choose a date from January 1, 1970 on.'; }
    return null;
}
