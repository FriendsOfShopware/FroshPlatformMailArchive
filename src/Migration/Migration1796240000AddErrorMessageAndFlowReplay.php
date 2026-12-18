<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Migration;

use Doctrine\DBAL\Connection;
use Shopware\Core\Framework\Migration\MigrationStep;

class Migration1796240000AddErrorMessageAndFlowReplay extends MigrationStep
{
    public function getCreationTimestamp(): int
    {
        return 1796240000;
    }

    /**
     * error_message holds why a mail failed (render error, empty body, transport error). flow_replay holds what
     * is needed to render a failed flow mail again. Both are NULL for every mail archived before this migration.
     * Added at the end of the table without foreign keys, so MySQL can add them without copying a large archive.
     */
    public function update(Connection $connection): void
    {
        if (!$this->columnExists($connection, 'frosh_mail_archive', 'error_message')) {
            $connection->executeStatement('ALTER TABLE `frosh_mail_archive` ADD COLUMN `error_message` LONGTEXT NULL');
        }

        if (!$this->columnExists($connection, 'frosh_mail_archive', 'flow_replay')) {
            $connection->executeStatement('ALTER TABLE `frosh_mail_archive` ADD COLUMN `flow_replay` JSON NULL');
        }
    }

    public function updateDestructive(Connection $connection): void
    {
    }
}
