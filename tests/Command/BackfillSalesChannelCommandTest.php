<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Tests\Command;

use Doctrine\DBAL\Connection;
use Frosh\MailArchive\Command\BackfillSalesChannelCommand;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Console\Tester\CommandTester;

/**
 * @internal
 */
#[CoversClass(BackfillSalesChannelCommand::class)]
class BackfillSalesChannelCommandTest extends TestCase
{
    public function testOrderIsUsedBeforeCustomerAndOnlyNullRowsAreTouched(): void
    {
        $statements = [];
        $connection = $this->createStub(Connection::class);
        $connection->method('executeStatement')->willReturnCallback(function (string $sql) use (&$statements): int {
            $statements[] = $sql;

            return \count($statements) === 1 ? 4 : 2;
        });

        $tester = new CommandTester(new BackfillSalesChannelCommand($connection));
        $tester->execute([]);

        static::assertSame(0, $tester->getStatusCode());
        static::assertCount(2, $statements);

        static::assertStringContainsString('JOIN `order` o ON o.id = m.order_id AND o.version_id = m.order_version_id', $statements[0]);
        static::assertStringContainsString('o.sales_channel_id', $statements[0]);
        static::assertStringContainsString('JOIN `customer` c ON c.id = m.`customerId`', $statements[1]);
        static::assertStringContainsString('c.sales_channel_id', $statements[1]);

        foreach ($statements as $sql) {
            static::assertStringContainsString('WHERE m.`salesChannelId` IS NULL', $sql);
        }

        static::assertStringContainsString('from the order for 4 mails', $tester->getDisplay());
        static::assertStringContainsString('from the customer for 2 mails', $tester->getDisplay());
    }
}
