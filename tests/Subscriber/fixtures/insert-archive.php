<?php

declare(strict_types=1);

use Shopware\Core\Framework\Adapter\Database\MySQLFactory;
use Shopware\Core\Framework\Uuid\Uuid;

require \dirname(__DIR__, 2) . '/TestBootstrapper.php';

[, $workerId, $outcome] = $argv;
$row = json_decode(stream_get_contents(\STDIN), true, flags: \JSON_THROW_ON_ERROR);
$row['id'] = Uuid::fromHexToBytes($row['id']);
$sender = MySQLFactory::create();
$sender->beginTransaction();
$sender->insert('frosh_mail_archive', $row);

fwrite(\STDOUT, "inserted\n");

// Release the insert only once the worker is waiting for it, regardless of machine speed.
$deadline = microtime(true) + 5;
while (!$sender->fetchOne(
    "SELECT 1 FROM information_schema.PROCESSLIST WHERE ID = ? AND INFO LIKE '%frosh_mail_archive%FOR UPDATE%'",
    [$workerId],
)) {
    if (microtime(true) >= $deadline) {
        throw new RuntimeException('The worker never waited for the archive insert.');
    }
    usleep(10000);
}

if ($outcome === 'commit') {
    $sender->commit();
} else {
    $sender->rollBack();
}
