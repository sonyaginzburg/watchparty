<?php
// Shared by groups.php (create a group, join a group) and owner_action.php
// (new join code), so the alphabet, length and rules only live in one place.

// Letters and digits only, with 0/O/1/I left out so a join code is never
// ambiguous when someone reads it out loud or copies it by hand.
// 31 characters, 6 per code: about 887 million possible codes.
const JOIN_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const JOIN_CODE_LENGTH   = 6;

// Failed join attempts allowed per user in any JOIN_ATTEMPT_WINDOW_MINUTES
// minutes (stored in the join_attempts table, so a new login doesn't reset it).
const JOIN_ATTEMPT_LIMIT          = 10;
const JOIN_ATTEMPT_WINDOW_MINUTES = 10;

// The most members a group can have, the owner included.
const MAX_GROUP_MEMBERS = 20;

function generateJoinCode() {
    $code = '';
    $max  = strlen(JOIN_CODE_ALPHABET) - 1;
    for ($i = 0; $i < JOIN_CODE_LENGTH; $i++) {
        $code .= JOIN_CODE_ALPHABET[random_int(0, $max)];
    }
    return $code;
}

// What the join form accepts: exactly 6 letters/digits (after trim + uppercase).
function isJoinCodeShaped($code) {
    return preg_match('/^[A-Z0-9]{' . JOIN_CODE_LENGTH . '}$/', $code) === 1;
}
