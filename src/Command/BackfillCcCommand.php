<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Command;

use Doctrine\DBAL\Connection;
use Frosh\MailArchive\Services\EmlFileManager;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Input\InputOption;
use Symfony\Component\Console\Output\OutputInterface;
use ZBateson\MailMimeParser\Header\AddressHeader;

#[AsCommand('frosh:mail-archive:backfill-cc', 'Fill the CC of mails archived before CC was stored, using their EML files')]
class BackfillCcCommand extends Command
{
    public function __construct(
        private readonly Connection $connection,
        private readonly EmlFileManager $emlFileManager,
    ) {
        parent::__construct();
    }

    protected function configure(): void
    {
        $this->addOption('batch-size', null, InputOption::VALUE_REQUIRED, 'Number of mails to process per batch', '500');
    }

    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        $option = $input->getOption('batch-size');
        $batchSize = \is_numeric($option) ? (int) $option : 0;
        if ($batchSize < 1) {
            $output->writeln('<error>The batch size must be a positive number.</error>');

            return Command::INVALID;
        }

        $updated = 0;
        $unreadable = 0;
        // Rows with an unreadable EML stay NULL, so the query continues after the last processed id instead of starting over
        $lastId = '';

        while (true) {
            /** @var list<array{id: string, eml_path: string}> $rows */
            $rows = $this->connection->fetchAllAssociative(
                'SELECT `id`, `eml_path` FROM `frosh_mail_archive` WHERE `cc` IS NULL AND `eml_path` IS NOT NULL AND `id` > :lastId ORDER BY `id` ASC LIMIT ' . $batchSize,
                ['lastId' => $lastId],
            );

            if ($rows === []) {
                break;
            }

            foreach ($rows as $row) {
                $lastId = $row['id'];
                $cc = $this->readCc($row['eml_path']);

                if ($cc === null) {
                    ++$unreadable;

                    continue;
                }

                $this->connection->executeStatement(
                    'UPDATE `frosh_mail_archive` SET `cc` = :cc WHERE `id` = :id AND `cc` IS NULL',
                    ['cc' => json_encode($cc, \JSON_THROW_ON_ERROR), 'id' => $row['id']],
                );
                ++$updated;
            }
        }

        $output->writeln(\sprintf('Updated CC of %d mails, %d mails could not be read and stay unknown.', $updated, $unreadable));

        return Command::SUCCESS;
    }

    /**
     * @return array<string, string>|null null if the EML cannot be read
     */
    private function readCc(string $emlPath): ?array
    {
        try {
            $message = $this->emlFileManager->getEmlAsMessage($emlPath);
        } catch (\Throwable) {
            return null;
        }

        if ($message === false) {
            return null;
        }

        $header = $message->getHeader('Cc');
        if (!$header instanceof AddressHeader) {
            return [];
        }

        $cc = [];
        foreach ($header->getAddresses() as $address) {
            $cc[$address->getEmail()] = $address->getName();
        }

        return $cc;
    }
}
