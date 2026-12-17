<?php
// Shared by groups.php (create a group) and owner_action.php (new join code),
// so the alphabet and generator only live in one place.

// Letters and digits only, with 0/O/1/I left out so a join code is never
// ambiguous when someone reads it out loud or copies it by hand.
const JOIN_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function generateJoinCode() {
    $code = '';
    $max  = strlen(JOIN_CODE_ALPHABET) - 1;
    for ($i = 0; $i < 8; $i++) {
        $code .= JOIN_CODE_ALPHABET[random_int(0, $max)];
    }
    return $code;
}
