<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Services;

use Shopware\Core\Content\Flow\Dispatching\StorableFlow;

/**
 * What the archive stores to render a flow mail again: the event name, the stored part of the flow
 * (IDs and scalars only, the same data delayed flow actions keep), the configuration of the
 * "send mail" action, and the language and currency of the original context.
 *
 * It travels as a JSON string in the mail data from FlowSendMailActionEvent to MailErrorEvent.
 * A JSON string, not an array: DataBag wraps arrays, and a string cannot be changed on the way.
 */
final class FlowReplayPayload
{
    public const DATA_KEY = 'froshMailArchiveFlowReplay';
    public const VERSION = 1;

    public static function encode(StorableFlow $flow): ?string
    {
        try {
            $context = $flow->getContext();

            return json_encode([
                'version' => self::VERSION,
                'eventName' => $flow->getName(),
                'flowId' => self::getFlowId($flow),
                'stored' => $flow->stored(),
                'config' => $flow->getConfig(),
                'languageId' => $context->getLanguageId(),
                'currencyId' => $context->getCurrencyId(),
            ], \JSON_THROW_ON_ERROR | \JSON_PRESERVE_ZERO_FRACTION);
        } catch (\Throwable) {
            // Something in the flow cannot be stored as JSON: the mail is archived without a replay.
            return null;
        }
    }

    /**
     * @param array<string, mixed> $mailData
     *
     * @return array<string, mixed>|null
     */
    public static function fromMailData(array $mailData): ?array
    {
        $json = $mailData[self::DATA_KEY] ?? null;
        if (!\is_string($json) || $json === '') {
            return null;
        }

        try {
            $payload = json_decode($json, true, 512, \JSON_THROW_ON_ERROR);
        } catch (\JsonException) {
            return null;
        }

        if (!\is_array($payload) || !self::isValid($payload)) {
            return null;
        }

        return [
            'version' => $payload['version'],
            'eventName' => $payload['eventName'],
            'flowId' => \is_string($payload['flowId'] ?? null) ? $payload['flowId'] : null,
            'stored' => $payload['stored'],
            'config' => $payload['config'],
            'languageId' => \is_string($payload['languageId'] ?? null) ? $payload['languageId'] : null,
            'currencyId' => \is_string($payload['currencyId'] ?? null) ? $payload['currencyId'] : null,
        ];
    }

    /**
     * @param array<mixed> $payload
     */
    public static function isValid(array $payload): bool
    {
        return ($payload['version'] ?? null) === self::VERSION
            && \is_string($payload['eventName'] ?? null) && $payload['eventName'] !== ''
            && \is_array($payload['stored'] ?? null)
            && \is_array($payload['config'] ?? null);
    }

    private static function getFlowId(StorableFlow $flow): ?string
    {
        try {
            return $flow->getFlowState()->flowId;
        } catch (\Throwable) {
            // No flow state (flow built outside the FlowExecutor) or flowId not initialised
            return null;
        }
    }
}
