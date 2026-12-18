<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Tests\Command;

use Doctrine\DBAL\Connection;
use Frosh\MailArchive\Command\BackfillCcCommand;
use Frosh\MailArchive\Services\EmlFileManager;
use League\Flysystem\Filesystem;
use League\Flysystem\InMemory\InMemoryFilesystemAdapter;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Console\Tester\CommandTester;
use Symfony\Component\Mime\Address;
use Symfony\Component\Mime\Email;

/**
 * @internal
 */
#[CoversClass(BackfillCcCommand::class)]
class BackfillCcCommandTest extends TestCase
{
    private const ID_WITH_CC = '018f8dd0865b7f37a99b37e811b91a01';
    private const ID_WITHOUT_CC = '018f8dd0865b7f37a99b37e811b91a02';
    private const ID_UNREADABLE = '018f8dd0865b7f37a99b37e811b91a03';
    private const ID_GROUP = '018f8dd0865b7f37a99b37e811b91a04';

    /**
     * @var array<string, array{eml_path: string|null, cc: string|null}>
     */
    private array $table = [];

    /**
     * @var list<int>
     */
    private array $batchSizes = [];

    public function testBackfillWritesCcFromTheEmlHeader(): void
    {
        $tester = $this->createTester();

        $tester->execute(['--batch-size' => '2']);

        static::assertSame(0, $tester->getStatusCode());
        static::assertSame('{"copy@example.com":"Copy Person","copy2@example.com":""}', $this->table[self::ID_WITH_CC]['cc']);
        static::assertSame('[]', $this->table[self::ID_WITHOUT_CC]['cc']);
        static::assertSame('{"member@example.com":"Group Member"}', $this->table[self::ID_GROUP]['cc']);
        static::assertStringContainsString('Updated CC of 3 mails, 1 mails could not be read', $tester->getDisplay());
    }

    public function testUnreadableEmlStaysNullAndDoesNotLoopForever(): void
    {
        $tester = $this->createTester();

        $tester->execute(['--batch-size' => '1']);

        static::assertNull($this->table[self::ID_UNREADABLE]['cc']);
        // four candidate rows, one per batch, plus the final empty query
        static::assertCount(5, $this->batchSizes);
    }

    public function testRowsWithoutEmlFileAreNotTouched(): void
    {
        $this->table['018f8dd0865b7f37a99b37e811b91a05'] = ['eml_path' => null, 'cc' => null];
        $tester = $this->createTester();

        $tester->execute([]);

        static::assertNull($this->table['018f8dd0865b7f37a99b37e811b91a05']['cc']);
    }

    public function testInvalidBatchSizeIsRejected(): void
    {
        $tester = $this->createTester();

        $tester->execute(['--batch-size' => '0']);

        static::assertNotSame(0, $tester->getStatusCode());
        static::assertSame([], $this->batchSizes);
    }

    private function createTester(): CommandTester
    {
        $filesystem = new Filesystem(new InMemoryFilesystemAdapter());
        $emlFileManager = new EmlFileManager($filesystem);

        $withCc = (new Email())->from('sender@example.com')->to('receiver@example.com')
            ->cc(new Address('copy@example.com', 'Copy Person'), 'copy2@example.com')
            ->subject('Archived mail')->text('Content');
        $withoutCc = (new Email())->from('sender@example.com')->to('receiver@example.com')
            ->subject('Archived mail')->text('Content');
        $group = "From: sender@example.com\r\nTo: receiver@example.com\r\nCc: Team: Group Member <member@example.com>;\r\nSubject: Archived mail\r\n\r\nContent";

        $this->table = [
            self::ID_WITH_CC => ['eml_path' => $emlFileManager->writeFile(self::ID_WITH_CC, $withCc->toString()), 'cc' => null],
            self::ID_WITHOUT_CC => ['eml_path' => $emlFileManager->writeFile(self::ID_WITHOUT_CC, $withoutCc->toString()), 'cc' => null],
            self::ID_UNREADABLE => ['eml_path' => 'mails/missing.eml.gz', 'cc' => null],
            self::ID_GROUP => ['eml_path' => $emlFileManager->writeFile(self::ID_GROUP, $group), 'cc' => null],
        ] + $this->table;

        $connection = $this->createStub(Connection::class);
        $connection->method('fetchAllAssociative')->willReturnCallback(function (string $sql, array $params): array {
            preg_match('/LIMIT (\d+)/', $sql, $matches);
            $limit = (int) $matches[1];
            $this->batchSizes[] = $limit;

            $rows = [];
            foreach ($this->table as $id => $row) {
                if ($row['cc'] === null && $row['eml_path'] !== null && $id > $params['lastId']) {
                    $rows[] = ['id' => $id, 'eml_path' => $row['eml_path']];
                }
            }
            usort($rows, static fn (array $a, array $b): int => strcmp($a['id'], $b['id']));

            return \array_slice($rows, 0, $limit);
        });
        $connection->method('executeStatement')->willReturnCallback(function (string $sql, array $params): int {
            $this->table[$params['id']]['cc'] = $params['cc'];

            return 1;
        });

        return new CommandTester(new BackfillCcCommand($connection, $emlFileManager));
    }
}
