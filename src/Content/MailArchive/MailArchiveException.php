<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Content\MailArchive;

use Shopware\Core\Framework\HttpException;
use Symfony\Component\HttpFoundation\Response;

class MailArchiveException extends HttpException
{
    public const NOT_FOUND_CODE = 'MAIL_ARCHIVE__NOT_FOUND';
    public const MISSING_PARAMETER_CODE = 'MAIL_ARCHIVE__MISSING_PARAMETER';
    public const INVALID_UUID_CODE = 'MAIL_ARCHIVE__PARAMETER_INVALID_UUID';
    public const INVALID_RECEIVER_CODE = 'MAIL_ARCHIVE__PARAMETER_INVALID_RECEIVER';
    public const UNREADABLE_EML_CODE = 'MAIL_ARCHIVE__UNREADABLE_EML';
    public const NOT_RESENDABLE_CODE = 'MAIL_ARCHIVE__NOT_RESENDABLE';
    public const RERENDER_UNAVAILABLE_CODE = 'MAIL_ARCHIVE__RERENDER_UNAVAILABLE';
    public const RERENDER_DATA_GONE_CODE = 'MAIL_ARCHIVE__RERENDER_DATA_GONE';
    public const RERENDER_FAILED_CODE = 'MAIL_ARCHIVE__RERENDER_FAILED';
    public const RERENDER_NOT_SENT_CODE = 'MAIL_ARCHIVE__RERENDER_NOT_SENT';

    public static function notFound(): self
    {
        return new self(
            Response::HTTP_NOT_FOUND,
            self::NOT_FOUND_CODE,
            'Cannot find mail in archive',
        );
    }

    public static function parameterMissing(string $parameter): self
    {
        return new self(
            Response::HTTP_BAD_REQUEST,
            self::MISSING_PARAMETER_CODE,
            'Parameter "{{parameter}}" is missing',
            ['parameter' => $parameter],
        );
    }

    public static function parameterInvalidUuid(string $parameter): self
    {
        return new self(
            Response::HTTP_BAD_REQUEST,
            self::INVALID_UUID_CODE,
            'Parameter "{{parameter}}" is not a valid UUID',
            ['parameter' => $parameter],
        );
    }

    public static function parameterInvalidReceiver(): self
    {
        return new self(
            Response::HTTP_BAD_REQUEST,
            self::INVALID_RECEIVER_CODE,
            'Parameter "{{parameter}}" must be a non-empty list of valid e-mail addresses',
            ['parameter' => 'receiver'],
        );
    }

    public static function unreadableEml(string $path): self
    {
        return new self(
            Response::HTTP_INTERNAL_SERVER_ERROR,
            self::UNREADABLE_EML_CODE,
            'Cannot read eml file at "{{path}}" or file is empty',
            ['path' => $path],
        );
    }

    /**
     * Neither an EML file nor a stored body nor a flow replay: there is nothing to send again.
     */
    public static function notResendable(): self
    {
        return new self(
            Response::HTTP_BAD_REQUEST,
            self::NOT_RESENDABLE_CODE,
            'This mail did not come from a flow and cannot be rendered again. Fix the template and trigger the mail again.',
        );
    }

    public static function rerenderUnavailable(string $reason): self
    {
        // The reason is appended, not put in as a {{ placeholder }}: placeholders run through preg_replace,
        // which would interpret "$1" in a Twig error message. It is also passed as parameter for the administration.
        return new self(
            Response::HTTP_BAD_REQUEST,
            self::RERENDER_UNAVAILABLE_CODE,
            'This mail cannot be rendered again: ' . $reason,
            ['reason' => $reason],
        );
    }

    public static function rerenderDataGone(string $entity, string $id): self
    {
        return new self(
            Response::HTTP_NOT_FOUND,
            self::RERENDER_DATA_GONE_CODE,
            'The data of this mail no longer exists (' . $entity . ' ' . $id . ').',
            ['entity' => $entity, 'id' => $id],
        );
    }

    public static function rerenderFailed(string $reason): self
    {
        return new self(
            Response::HTTP_BAD_REQUEST,
            self::RERENDER_FAILED_CODE,
            'The mail could not be rendered again: ' . $reason,
            ['reason' => $reason],
        );
    }

    /**
     * The flow action ended without a mail, e.g. the mail template was deleted or no recipient is left.
     */
    public static function rerenderNotSent(): self
    {
        return new self(
            Response::HTTP_BAD_REQUEST,
            self::RERENDER_NOT_SENT_CODE,
            'The flow action did not send a mail. The mail template may have been deleted or there is no recipient.',
        );
    }
}
