<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Migration;

use Doctrine\DBAL\Connection;
use Shopware\Core\Framework\Migration\MigrationStep;

class Migration1796220000AddCcAndBcc extends MigrationStep
{
    public function getCreationTimestamp(): int
    {
        return 1796220000;
    }

    /**
     * NULL means "not known" (mails archived before this migration), an empty JSON array means "known, none".
     * Added at the end of the table, so MySQL can add them without copying a large archive.
     */
    public function update(Connection $connection): void
    {
        if (!$this->columnExists($connection, 'frosh_mail_archive', 'cc')) {
            $connection->executeStatement('ALTER TABLE `frosh_mail_archive` ADD COLUMN `cc` JSON NULL');
        }

        if (!$this->columnExists($connection, 'frosh_mail_archive', 'bcc')) {
            $connection->executeStatement('ALTER TABLE `frosh_mail_archive` ADD COLUMN `bcc` JSON NULL');
        }
    }

    public function updateDestructive(Connection $connection): void
    {
    }
}
