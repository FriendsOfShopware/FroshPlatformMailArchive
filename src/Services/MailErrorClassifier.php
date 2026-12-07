<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Services;

use Shopware\Core\Content\MailTemplate\Service\Event\MailErrorEvent;
use Symfony\Component\Mime\Email;

/**
 * Tells the situations apart in which Shopware's MailService dispatches a MailErrorEvent.
 *
 * In 6.7.16 MailService dispatches it at seven places:
 * - subject, sender name or content could not be rendered: no mail yet, with the Twig exception -> RENDER_FAILED
 * - the rendered body is empty: with the mail -> BODY_EMPTY
 * - the transport failed: with the mail, which carries the archive id our MailSender added -> TRANSPORT_FAILED
 * - an attachment is invalid or a media file has an external URL: a warning, the mail is still sent -> IGNORE
 * - no sender address is configured: no mail and no exception, MailService carries on -> IGNORE
 *
 * MailErrorEvent::getData() and getMail() exist since Shopware 6.7.16.0; on older versions (all of 6.6 and
 * 6.7 before 6.7.16) everything is IGNORE and failed mails are only logged, as before.
 */
final class MailErrorClassifier
{
    public const RENDER_FAILED = 'render_failed';
    public const BODY_EMPTY = 'body_empty';
    public const TRANSPORT_FAILED = 'transport_failed';
    public const IGNORE = 'ignore';

    private static ?bool $supported = null;

    /**
     * getData() and getMail() exist since Shopware 6.7.16.0. Checked by reflection, so static analysis
     * against a current version does not consider the check superfluous.
     */
    public static function isSupported(MailErrorEvent $event): bool
    {
        if (self::$supported === null) {
            $class = new \ReflectionClass($event);
            self::$supported = $class->hasMethod('getData') && $class->hasMethod('getMail');
        }

        return self::$supported;
    }

    /**
     * @return array<string, mixed>
     */
    public static function getData(MailErrorEvent $event): array
    {
        $data = self::isSupported($event) ? self::call($event, 'getData') : null;
        if (!\is_array($data)) {
            return [];
        }

        /** @var array<string, mixed> $data the template data of MailService::send() */
        return $data;
    }

    public static function getMail(MailErrorEvent $event): ?Email
    {
        $mail = self::isSupported($event) ? self::call($event, 'getMail') : null;

        return $mail instanceof Email ? $mail : null;
    }

    public static function getSalesChannelId(MailErrorEvent $event): ?string
    {
        $salesChannelId = self::call($event, 'getSalesChannelId');

        return \is_string($salesChannelId) ? $salesChannelId : null;
    }

    public static function classify(MailErrorEvent $event): string
    {
        if (!self::isSupported($event)) {
            return self::IGNORE;
        }

        $mail = self::getMail($event);

        if ($mail instanceof Email) {
            if (self::getArchiveId($mail) !== null) {
                return self::TRANSPORT_FAILED;
            }

            if (self::hasEmptyBody($mail) || strcasecmp(trim((string) $event->getMessage()), 'Mail body is null') === 0) {
                return self::BODY_EMPTY;
            }

            return self::IGNORE;
        }

        // Only the render failures carry the exception; the warnings about skipped attachments and the missing sender do not.
        return $event->getThrowable() !== null ? self::RENDER_FAILED : self::IGNORE;
    }

    public static function getArchiveId(Email $mail): ?string
    {
        $headers = $mail->getHeaders();
        $id = $headers->get(MailSender::FROSH_MESSAGE_ID_HEADER)?->getBodyAsString()
            ?? $headers->get(MailSender::LEGACY_FROSH_MESSAGE_ID_HEADER)?->getBodyAsString();

        return \is_string($id) && $id !== '' ? $id : null;
    }

    /**
     * The message for the archive: MailService's own text, which already contains the exception message.
     */
    public static function getErrorMessage(MailErrorEvent $event): string
    {
        $message = trim((string) $event->getMessage());
        if ($message !== '') {
            return $message;
        }

        $throwable = $event->getThrowable();

        return $throwable !== null && $throwable->getMessage() !== '' ? $throwable->getMessage() : 'Unknown mail error';
    }

    /**
     * The message of the innermost exception, e.g. the SMTP error inside MailService's "Could not send mail" wrapper.
     */
    public static function getRootMessage(?\Throwable $throwable): string
    {
        if ($throwable === null) {
            return '';
        }

        while ($throwable->getPrevious() !== null) {
            $throwable = $throwable->getPrevious();
        }

        return trim($throwable->getMessage());
    }

    private static function hasEmptyBody(Email $mail): bool
    {
        foreach ([$mail->getHtmlBody(), $mail->getTextBody()] as $body) {
            if ($body === null) {
                continue;
            }

            if (!\is_string($body) || trim($body) !== '') {
                return false;
            }
        }

        return true;
    }

    /**
     * Calls a getter that older Shopware versions do not have (the plugin also supports 6.6).
     * Called by name, so static analysis against 6.6 does not report the missing method.
     */
    private static function call(MailErrorEvent $event, string $method): mixed
    {
        return method_exists($event, $method) ? $event->{$method}() : null;
    }
}
