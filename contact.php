<?php
session_start();
require 'db.php';
require 'mailer.php';
$config = require 'config.php';

// Short helpers.
function e($text) {
    return htmlspecialchars((string) $text, ENT_QUOTES, 'UTF-8');
}
require_once 'flash.php';
function postText($key) {
    $value = $_POST[$key] ?? '';
    return is_string($value) ? trim($value) : '';
}

$errors = [];
$old = ['name' => '', 'email' => '', 'subject' => '', 'message' => ''];

// If the visitor is logged in, fill in their name and email for them.
$userId = (!empty($_SESSION['LoggedIn']) && !empty($_SESSION['user_id'])) ? (int) $_SESSION['user_id'] : null;
if ($userId) {
    $stmt = $pdo->prepare('SELECT username, email FROM users WHERE user_id = ?');
    $stmt->execute([$userId]);
    if ($member = $stmt->fetch()) {
        $old['name']  = $member['username'];
        $old['email'] = $member['email'];
    }
}

// A secret token that proves the form came from our own page.
if (empty($_SESSION['csrf'])) {
    $_SESSION['csrf'] = bin2hex(random_bytes(16));
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $old['name']    = postText('name');
    $old['email']   = postText('email');
    $old['subject'] = postText('subject');
    $old['message'] = postText('message');

    // ---------- Validation ----------
    if (!hash_equals($_SESSION['csrf'], postText('csrf'))) {
        $errors[] = 'Your session expired. Please try again.';
    }

    $nameLength = mb_strlen($old['name']);
    if ($nameLength < 1) {
        $errors[] = 'Please enter your name.';
    } elseif ($nameLength > 80) {
        $errors[] = 'Your name must be 80 characters or fewer.';
    }

    if ($old['email'] === '' || !filter_var($old['email'], FILTER_VALIDATE_EMAIL) || mb_strlen($old['email']) > 255) {
        $errors[] = 'Please enter a valid email address, so we can reply.';
    }

    $subjectLength = mb_strlen($old['subject']);
    if ($subjectLength < 1) {
        $errors[] = 'Please enter a subject.';
    } elseif ($subjectLength > 150) {
        $errors[] = 'The subject must be 150 characters or fewer.';
    } elseif (preg_match('/[\r\n]/', $old['subject'])) {
        $errors[] = 'The subject must be a single line.';
    }

    $messageLength = mb_strlen($old['message']);
    if ($messageLength < 1) {
        $errors[] = 'Please write your comment or question.';
    } elseif ($messageLength > 2000) {
        $errors[] = 'Your message must be 2000 characters or fewer.';
    }

    // ---------- Save, then email ----------
    if (!$errors) {
        $messageId = null;
        try {
            // 1. Save the message first, so it is never lost if the email fails.
            $save = $pdo->prepare(
                'INSERT INTO contact_messages (user_id, name, email, subject, message) VALUES (?, ?, ?, ?, ?)'
            );
            $save->execute([$userId, $old['name'], $old['email'], $old['subject'], $old['message']]);
            $messageId = (int) $pdo->lastInsertId();
        } catch (PDOException $ex) {
            error_log('contact.php: ' . $ex->getMessage());
            $errors[] = 'Sorry, we could not save your message. Please try again.';
        }

        if ($messageId) {
            // 2. Try to email it to the administrator.
            //    The Playwright test servers set WATCHPARTY_MAIL_OFF=1, so tests never send real email.
            $sent = (getenv('WATCHPARTY_MAIL_OFF') === '1')
                ? false
                : sendContactEmail($config, $old['name'], $old['email'], $old['subject'], $old['message']);

            // 3. Remember whether the email went out.
            if ($sent) {
                $pdo->prepare('UPDATE contact_messages SET email_sent = 1 WHERE message_id = ?')
                    ->execute([$messageId]);
            }

            // Back to the page with a one-time notice (so a refresh can't send it twice).
            if ($sent) {
                flash('Thanks! Your message was sent. We will reply to the email address you gave us.');
            } else {
                flash('We saved your message, but the email could not be sent right now. We will still see it, so there is no need to send it again.', 'warn');
            }
            header('Location: contact.php');
            exit;
        }
    }
}

include 'header.php';
?>
<section class="page">
  <div class="wrap narrow">
    <h1>Contact us</h1>
    <p>Have a comment or a question? Send it to us and we will get back to you.</p>

    <?php if ($errors): ?>
      <div class="error-box" role="alert">
        <p><strong>Please fix the following:</strong></p>
        <ul>
          <?php foreach ($errors as $error): ?>
            <li><?php echo e($error); ?></li>
          <?php endforeach; ?>
        </ul>
      </div>
    <?php endif; ?>

    <form action="contact.php" method="post" class="form">
      <input type="hidden" name="csrf" value="<?php echo e($_SESSION['csrf']); ?>">

      <label for="name">Your name</label>
      <input type="text" id="name" name="name" maxlength="80" required value="<?php echo e($old['name']); ?>">

      <label for="email">Your email</label>
      <input type="email" id="email" name="email" maxlength="255" required value="<?php echo e($old['email']); ?>">

      <label for="subject">Subject</label>
      <input type="text" id="subject" name="subject" maxlength="150" required value="<?php echo e($old['subject']); ?>">

      <label for="message">Your comment or question</label>
      <textarea id="message" name="message" rows="7" maxlength="2000" required><?php echo e($old['message']); ?></textarea>

      <input class="btn" type="submit" value="Send message">
    </form>
  </div>
</section>
<?php include 'footer.php'; ?>
