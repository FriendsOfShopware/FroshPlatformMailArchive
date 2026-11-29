<?php declare(strict_types=1);

namespace Frosh\MailArchive\Tests\Services;

use Frosh\MailArchive\Services\FroshToolsChecker;
use Frosh\MailArchive\Services\MailSender;
use Frosh\Tools\Components\Health\Checker\CheckerInterface;
use Frosh\Tools\Components\Health\HealthCollection;
use Frosh\Tools\Components\Health\SettingsResult;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Shopware\Core\Framework\Context;
use Shopware\Core\Framework\DataAbstractionLayer\EntityCollection;
use Shopware\Core\Framework\DataAbstractionLayer\Search\Criteria;
use Shopware\Core\Framework\DataAbstractionLayer\Search\Filter\EqualsFilter;
use Shopware\Core\Framework\DataAbstractionLayer\Search\Filter\RangeFilter;
use Shopware\Core\Framework\DataAbstractionLayer\Search\IdSearchResult;
use Shopware\Core\Test\Stub\DataAbstractionLayer\StaticEntityRepository;

/**
 * @internal
 */
#[CoversClass(FroshToolsChecker::class)]
class FroshToolsCheckerTest extends TestCase
{
    protected function setUp(): void
    {
        if (!interface_exists(CheckerInterface::class)) {
            static::markTestSkipped('frosh/tools is not installed');
        }
    }

    public function testNoRecentFailedMailsIsGreen(): void
    {
        $result = $this->collect(0);

        static::assertSame(SettingsResult::GREEN, $result->state);
        static::assertSame('0', $result->current);
    }

    public function testRecentFailedMailsAreAWarningInsteadOfAnError(): void
    {
        $result = $this->collect(5);

        static::assertSame(SettingsResult::WARNING, $result->state);
        static::assertSame('5', $result->current);
    }

    public function testOnlyRecentFailedMailsAreCounted(): void
    {
        $criteria = null;
        $this->collect(0, $criteria);

        static::assertInstanceOf(Criteria::class, $criteria);

        $failedFilter = null;
        $createdFilter = null;

        foreach ($criteria->getFilters() as $filter) {
            if ($filter instanceof EqualsFilter && $filter->getField() === 'transportState') {
                $failedFilter = $filter;
            }

            if ($filter instanceof RangeFilter && $filter->getField() === 'createdAt') {
                $createdFilter = $filter;
            }
        }

        static::assertInstanceOf(EqualsFilter::class, $failedFilter);
        static::assertSame(MailSender::TRANSPORT_STATE_FAILED, $failedFilter->getValue());

        static::assertInstanceOf(RangeFilter::class, $createdFilter);
        static::assertTrue($createdFilter->hasParameter(RangeFilter::GTE));

        $threshold = new \DateTimeImmutable((string) $createdFilter->getParameter(RangeFilter::GTE));
        $expected = new \DateTimeImmutable(\sprintf('-%d days', FroshToolsChecker::LOOKBACK_DAYS));

        static::assertEqualsWithDelta($expected->getTimestamp(), $threshold->getTimestamp(), 60);
    }

    private function collect(int $failedCount, ?Criteria &$capturedCriteria = null): SettingsResult
    {
        /** @var StaticEntityRepository<EntityCollection> $repository */
        $repository = StaticEntityRepository::of(EntityCollection::class, [
            static function (Criteria $criteria, Context $context) use ($failedCount, &$capturedCriteria): IdSearchResult {
                $capturedCriteria = $criteria;

                return new IdSearchResult($failedCount, [], $criteria, $context);
            },
        ]);

        $collection = new HealthCollection();
        (new FroshToolsChecker($repository))->collect($collection);

        $result = $collection->first();
        static::assertInstanceOf(SettingsResult::class, $result);

        return $result;
    }
}
