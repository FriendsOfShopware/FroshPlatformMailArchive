<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Migration;

use Doctrine\DBAL\Connection;
use Shopware\Core\Framework\Migration\MigrationStep;

class Migration1796230000AddTrigger extends MigrationStep
{
    public function getCreationTimestamp(): int
    {
        return 1796230000;
    }

    /**
     * NULL means "not known" (mails archived before this migration). Added at the end of the table,
     * so MySQL can add them without copying a large archive. No foreign key on trigger_user_id for the
     * same reason: adding one copies the table; a deleted user only loses the name in the list.
     */
    public function update(Connection $connection): void
    {
        if (!$this->columnExists($connection, 'frosh_mail_archive', 'trigger_type')) {
            $connection->executeStatement('ALTER TABLE `frosh_mail_archive` ADD COLUMN `trigger_type` VARCHAR(32) NULL');
        }

        if (!$this->columnExists($connection, 'frosh_mail_archive', 'trigger_detail')) {
            $connection->executeStatement('ALTER TABLE `frosh_mail_archive` ADD COLUMN `trigger_detail` VARCHAR(255) NULL');
        }

        if (!$this->columnExists($connection, 'frosh_mail_archive', 'trigger_user_id')) {
            $connection->executeStatement('ALTER TABLE `frosh_mail_archive` ADD COLUMN `trigger_user_id` BINARY(16) NULL');
        }
    }

    public function updateDestructive(Connection $connection): void
    {
    }
}
