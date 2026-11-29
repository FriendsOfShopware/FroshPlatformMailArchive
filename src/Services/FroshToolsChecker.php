<?php declare(strict_types=1);

namespace Frosh\MailArchive\Services;

use Frosh\MailArchive\Content\MailArchive\MailArchiveEntity;
use Frosh\Tools\Components\Health\Checker\CheckerInterface;
use Frosh\Tools\Components\Health\HealthCollection;
use Frosh\Tools\Components\Health\SettingsResult;
use Shopware\Core\Defaults;
use Shopware\Core\Framework\Api\Context\SystemSource;
use Shopware\Core\Framework\Context;
use Shopware\Core\Framework\DataAbstractionLayer\EntityCollection;
use Shopware\Core\Framework\DataAbstractionLayer\EntityRepository;
use Shopware\Core\Framework\DataAbstractionLayer\Search\Criteria;
use Shopware\Core\Framework\DataAbstractionLayer\Search\Filter\EqualsFilter;
use Shopware\Core\Framework\DataAbstractionLayer\Search\Filter\RangeFilter;
use Symfony\Component\DependencyInjection\Attribute\AutoconfigureTag;

if (\interface_exists(CheckerInterface::class)
    && \class_exists(HealthCollection::class)
    && \class_exists(SettingsResult::class)) {
    #[AutoconfigureTag('frosh_tools.health_checker')]
    class FroshToolsChecker implements CheckerInterface
    {
        /**
         * Only failures from this period are reported, so older undeliverable
         * mails do not keep the shop flagged forever.
         */
        public const LOOKBACK_DAYS = 7;

        /**
         * @param EntityRepository<EntityCollection<MailArchiveEntity>> $froshMailArchiveRepository
         */
        public function __construct(
            private readonly EntityRepository $froshMailArchiveRepository,
        ) {
        }

        public function collect(HealthCollection $collection): void
        {
            $criteria = new Criteria();
            $criteria->addFilter(new EqualsFilter('transportState', MailSender::TRANSPORT_STATE_FAILED));
            $criteria->addFilter(new RangeFilter('createdAt', [
                RangeFilter::GTE => (new \DateTimeImmutable(\sprintf('-%d days', self::LOOKBACK_DAYS)))
                    ->format(Defaults::STORAGE_DATE_TIME_FORMAT),
            ]));

            $count = $this->froshMailArchiveRepository->searchIds($criteria, new Context(new SystemSource()))->getTotal();

            $result = new SettingsResult();
            $result->assign([
                'id' => 'frosh_mail_archive_failed',
                'snippet' => \sprintf('Failed mails in MailArchive (last %d days)', self::LOOKBACK_DAYS),
                'current' => (string) $count,
                'recommended' => '0',
                // Undeliverable mails are usually caused by customers entering a
                // wrong address, which is normal shop operation. That should not
                // turn the whole shop status critical, so this is only a warning.
                'state' => $count === 0 ? SettingsResult::GREEN : SettingsResult::WARNING,
            ]);

            $collection->add($result);
        }
    }
} else {
    class FroshToolsChecker
    {
    }
}
