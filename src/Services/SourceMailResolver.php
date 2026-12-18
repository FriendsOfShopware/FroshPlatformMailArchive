<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Services;

use Frosh\MailArchive\Content\MailArchive\MailArchiveEntity;
use Frosh\MailArchive\Content\MailArchive\MailArchiveException;
use Shopware\Core\Framework\Context;
use Shopware\Core\Framework\DataAbstractionLayer\EntityCollection;
use Shopware\Core\Framework\DataAbstractionLayer\EntityRepository;
use Shopware\Core\Framework\DataAbstractionLayer\Search\Criteria;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\RequestStack;

/**
 * A mail created while the resend route runs belongs to the send history of the mail being resent.
 * Used for sent mails (MailSender) and for mails whose rendering failed again (FailedMailSubscriber).
 */
class SourceMailResolver
{
    public const RESEND_ROUTE = 'api.action.frosh-mail-archive.resend-mail';

    /**
     * @param EntityRepository<EntityCollection<MailArchiveEntity>> $froshMailArchiveRepository
     */
    public function __construct(
        private readonly RequestStack $requestStack,
        private readonly EntityRepository $froshMailArchiveRepository,
    ) {
    }

    public function resolve(Context $context): ?string
    {
        $request = $this->requestStack->getMainRequest();
        if (!$request instanceof Request) {
            return null;
        }

        if ($request->attributes->get('_route') !== self::RESEND_ROUTE) {
            return null;
        }

        $sourceMailId = $request->request->get('mailId');

        if (!\is_string($sourceMailId)) {
            throw MailArchiveException::parameterMissing('mailId in request');
        }

        /** @var MailArchiveEntity|null $sourceMail */
        $sourceMail = $this->froshMailArchiveRepository->search(new Criteria([$sourceMailId]), $context)->getEntities()->first();

        // In case the source mail is a resend, we want to save the original source mail id
        return $sourceMail?->getSourceMailId() ?? $sourceMailId;
    }
}
