<?php
use PHPMailer\PHPMailer\PHPMailer;
use PHPMailer\PHPMailer\Exception;

require __DIR__ . '/PHPMailer/src/Exception.php';
require __DIR__ . '/PHPMailer/src/PHPMailer.php';
require __DIR__ . '/PHPMailer/src/SMTP.php';

// Emails one Contact Us message to the site administrator.
// Returns true if the email was sent, false if anything went wrong.
function sendContactEmail($config, $name, $email, $subject, $message) {
    $mail = new PHPMailer(true);   // true = throw an Exception when something fails

    try {
        // How to connect to the mail server (Gmail).
        $mail->isSMTP();
        $mail->Host     = $config['smtp_host'];
        $mail->Port     = $config['smtp_port'];
        $mail->SMTPAuth = ($config['smtp_user'] !== '');
        $mail->Username = $config['smtp_user'];
        $mail->Password = $config['smtp_pass'];
        if ($config['smtp_secure'] === 'ssl') {
            $mail->SMTPSecure = PHPMailer::ENCRYPTION_SMTPS;
        } elseif ($config['smtp_secure'] === 'tls') {
            $mail->SMTPSecure = PHPMailer::ENCRYPTION_STARTTLS;
        }
        $mail->Timeout = 10;        // give up after 10 seconds instead of hanging the page
        $mail->CharSet = 'UTF-8';

        // Who it is from and who gets it. Gmail always sends "from" the signed-in account,
        // so the visitor's address goes in Reply-To: hitting Reply answers the visitor.
        $mail->setFrom($config['mail_from'], $config['mail_from_name']);
        $mail->addAddress($config['mail_to']);
        $mail->addReplyTo($email, $name);

        // The message itself (plain text).
        $mail->isHTML(false);
        $mail->Subject = '[WatchParty] ' . $subject;
        $mail->Body    = "New message from the WatchParty Contact Us page\n\n"
                       . "Name:    $name\n"
                       . "Email:   $email\n"
                       . "Subject: $subject\n\n"
                       . $message . "\n";

        $mail->send();
        return true;
    } catch (Exception $ex) {
        // Details go to the Apache error log (xampp/apache/logs/error.log), not to the visitor.
        error_log('mailer.php: ' . $mail->ErrorInfo);
        return false;
    }
}
