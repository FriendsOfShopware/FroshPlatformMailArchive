<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Services;

use Frosh\MailArchive\Content\MailArchive\MailArchiveException;
use Symfony\Component\Mime\Address;

interface FlowMailReplayerInterface
{
    /**
     * Renders a flow mail again from its stored replay payload, with today's data and template, and sends it.
     * Returns only when a mail was sent.
     *
     * @param array<string, mixed> $payload the flowReplay column of the archived mail
     * @param non-empty-list<Address>|null $recipients replace the recipients of the flow action, null keeps them
     *
     * @throws MailArchiveException RERENDER_* codes: data gone, rendering failed again, nothing sent, not possible
     */
    public function replay(array $payload, ?array $recipients): void;
}
