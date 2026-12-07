<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Command;

use Doctrine\DBAL\Connection;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Output\OutputInterface;

#[AsCommand('frosh:mail-archive:backfill-sales-channel', 'Fill the missing sales channel of archived mails from their order or customer')]
class BackfillSalesChannelCommand extends Command
{
    public function __construct(
        private readonly Connection $connection,
    ) {
        parent::__construct();
    }

    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        // The channel of the order is exact, so it is applied first
        $fromOrder = (int) $this->connection->executeStatement(
            'UPDATE `frosh_mail_archive` m
             INNER JOIN `order` o ON o.id = m.order_id AND o.version_id = m.order_version_id
             SET m.`salesChannelId` = o.sales_channel_id
             WHERE m.`salesChannelId` IS NULL'
        );

        // The channel of the customer is the one they registered in, an approximation
        $fromCustomer = (int) $this->connection->executeStatement(
            'UPDATE `frosh_mail_archive` m
             INNER JOIN `customer` c ON c.id = m.`customerId`
             SET m.`salesChannelId` = c.sales_channel_id
             WHERE m.`salesChannelId` IS NULL'
        );

        $output->writeln(\sprintf('Sales channel taken from the order for %d mails.', $fromOrder));
        $output->writeln(\sprintf('Sales channel taken from the customer for %d mails.', $fromCustomer));

        return Command::SUCCESS;
    }
}
