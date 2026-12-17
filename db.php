<?php
// Connects to MySQL and gives every page a $pdo variable to use.
$host   = 'localhost';
$dbname = getenv('WATCHPARTY_DB') ?: 'watchparty';
$dbuser = 'root';
$dbpass = '';          // XAMPP's default root password is empty

try {
    $pdo = new PDO("mysql:host=$host;dbname=$dbname;charset=utf8mb4", $dbuser, $dbpass, [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
} catch (PDOException $e) {
    http_response_code(500);
    exit('Sorry, the site could not connect to the database.');
}