<?php

declare(strict_types=1);

namespace Frosh\MailArchive\Content\MailArchive;

use Shopware\Core\Checkout\Customer\CustomerEntity;
use Shopware\Core\Checkout\Order\OrderEntity;
use Shopware\Core\Content\Flow\FlowEntity;
use Shopware\Core\Content\MailTemplate\MailTemplateEntity;
use Shopware\Core\Framework\DataAbstractionLayer\Entity;
use Shopware\Core\Framework\DataAbstractionLayer\EntityCollection;
use Shopware\Core\Framework\DataAbstractionLayer\EntityIdTrait;
use Shopware\Core\System\SalesChannel\SalesChannelEntity;
use Shopware\Core\System\User\UserEntity;

class MailArchiveEntity extends Entity
{
    use EntityIdTrait;

    /**
     * @var array<string, string>
     */
    protected array $sender;

    /**
     * @var array<string, string>
     */
    protected array $receiver;

    /**
     * @var array<string, string>|null null if unknown (archived before CC was stored)
     */
    protected ?array $cc = null;

    /**
     * @var array<string, string>|null null if unknown (archived before BCC was stored)
     */
    protected ?array $bcc = null;

    protected string $subject;

    protected ?string $plainText = null;

    protected ?string $htmlText = null;

    protected ?string $transportState = null;

    /**
     * null if unknown (archived before the trigger was stored)
     */
    protected ?string $triggerType = null;

    protected ?string $triggerDetail = null;

    protected ?string $triggerUserId = null;

    protected ?UserEntity $triggerUser = null;

    protected ?string $emlPath = null;

    /**
     * Why the mail failed: render error, empty body or transport error. null if it did not fail.
     */
    protected ?string $errorMessage = null;

    /**
     * What is needed to render a failed flow mail again, see FlowMailReplayer. null for every other mail.
     *
     * @var array<string, mixed>|null
     */
    protected ?array $flowReplay = null;

    protected ?string $salesChannelId = null;

    protected ?SalesChannelEntity $salesChannel = null;

    protected ?string $customerId = null;

    protected ?CustomerEntity $customer = null;

    protected ?string $orderId = null;

    protected ?string $orderVersionId = null;

    protected ?OrderEntity $order = null;

    protected ?string $flowId = null;

    protected ?FlowEntity $flow = null;

    /**
     * @var EntityCollection<MailArchiveAttachmentEntity>|null
     */
    protected ?EntityCollection $attachments = null;

    protected ?string $sourceMailId = null;

    protected ?MailArchiveEntity $sourceMail = null;

    /**
     * @var EntityCollection<MailArchiveEntity>|null
     */
    protected ?EntityCollection $sourceMails = null;

    protected ?string $mailTemplateId = null;

    protected ?MailTemplateEntity $mailTemplate = null;

    /**
     * @return array<string, string>
     */
    public function getSender(): array
    {
        return $this->sender;
    }

    /**
     * @param array<string, string> $sender
     */
    public function setSender(array $sender): void
    {
        $this->sender = $sender;
    }

    /**
     * @return array<string, string>
     */
    public function getReceiver(): array
    {
        return $this->receiver;
    }

    /**
     * @param array<string, string> $receiver
     */
    public function setReceiver(array $receiver): void
    {
        $this->receiver = $receiver;
    }

    /**
     * @return array<string, string>|null
     */
    public function getCc(): ?array
    {
        return $this->cc;
    }

    /**
     * @param array<string, string>|null $cc
     */
    public function setCc(?array $cc): void
    {
        $this->cc = $cc;
    }

    /**
     * @return array<string, string>|null
     */
    public function getBcc(): ?array
    {
        return $this->bcc;
    }

    /**
     * @param array<string, string>|null $bcc
     */
    public function setBcc(?array $bcc): void
    {
        $this->bcc = $bcc;
    }

    public function getSubject(): string
    {
        return $this->subject;
    }

    public function setSubject(string $subject): void
    {
        $this->subject = $subject;
    }

    public function getPlainText(): ?string
    {
        return $this->plainText;
    }

    public function setPlainText(?string $plainText): void
    {
        $this->plainText = $plainText;
    }

    public function getHtmlText(): ?string
    {
        return $this->htmlText;
    }

    public function setHtmlText(?string $htmlText): void
    {
        $this->htmlText = $htmlText;
    }

    public function getEmlPath(): ?string
    {
        return $this->emlPath;
    }

    public function setEmlPath(?string $emlPath): void
    {
        $this->emlPath = $emlPath;
    }

    public function getSalesChannelId(): ?string
    {
        return $this->salesChannelId;
    }

    public function setSalesChannelId(?string $salesChannelId): void
    {
        $this->salesChannelId = $salesChannelId;
    }

    public function getSalesChannel(): ?SalesChannelEntity
    {
        return $this->salesChannel;
    }

    public function setSalesChannel(?SalesChannelEntity $salesChannel): void
    {
        $this->salesChannel = $salesChannel;
    }

    public function getCustomerId(): ?string
    {
        return $this->customerId;
    }

    public function setCustomerId(?string $customerId): void
    {
        $this->customerId = $customerId;
    }

    public function getCustomer(): ?CustomerEntity
    {
        return $this->customer;
    }

    public function setCustomer(?CustomerEntity $customer): void
    {
        $this->customer = $customer;
    }

    /**
     * @return EntityCollection<MailArchiveAttachmentEntity>|null
     */
    public function getAttachments(): ?EntityCollection
    {
        return $this->attachments;
    }

    /**
     * @param EntityCollection<MailArchiveAttachmentEntity> $attachments
     */
    public function setAttachments(EntityCollection $attachments): void
    {
        $this->attachments = $attachments;
    }

    public function getSourceMailId(): ?string
    {
        return $this->sourceMailId;
    }

    public function setSourceMailId(string $sourceMailId): void
    {
        $this->sourceMailId = $sourceMailId;
    }

    public function getSourceMail(): ?MailArchiveEntity
    {
        return $this->sourceMail;
    }

    public function setSourceMail(MailArchiveEntity $sourceMail): void
    {
        $this->sourceMail = $sourceMail;
    }

    public function getTransportState(): ?string
    {
        return $this->transportState;
    }

    public function setTransportState(string $transportState): void
    {
        $this->transportState = $transportState;
    }

    /**
     * @return EntityCollection<MailArchiveEntity>|null
     */
    public function getSourceMails(): ?EntityCollection
    {
        return $this->sourceMails;
    }

    /**
     * @param EntityCollection<MailArchiveEntity> $sourceMails
     */
    public function setSourceMails(EntityCollection $sourceMails): void
    {
        $this->sourceMails = $sourceMails;
    }

    public function getOrderId(): ?string
    {
        return $this->orderId;
    }

    public function setOrderId(?string $orderId): void
    {
        $this->orderId = $orderId;
    }

    public function getOrder(): ?OrderEntity
    {
        return $this->order;
    }

    public function setOrder(?OrderEntity $order): void
    {
        $this->order = $order;
    }

    public function getFlowId(): ?string
    {
        return $this->flowId;
    }

    public function setFlowId(?string $flowId): void
    {
        $this->flowId = $flowId;
    }

    public function getFlow(): ?FlowEntity
    {
        return $this->flow;
    }

    public function setFlow(?FlowEntity $flow): void
    {
        $this->flow = $flow;
    }

    public function getOrderVersionId(): ?string
    {
        return $this->orderVersionId;
    }

    public function setOrderVersionId(?string $orderVersionId): void
    {
        $this->orderVersionId = $orderVersionId;
    }

    public function getMailTemplateId(): ?string
    {
        return $this->mailTemplateId;
    }

    public function setMailTemplateId(?string $mailTemplateId): void
    {
        $this->mailTemplateId = $mailTemplateId;
    }

    public function getMailTemplate(): ?MailTemplateEntity
    {
        return $this->mailTemplate;
    }

    public function setMailTemplate(?MailTemplateEntity $mailTemplate): void
    {
        $this->mailTemplate = $mailTemplate;
    }

    public function getTriggerType(): ?string
    {
        return $this->triggerType;
    }

    public function setTriggerType(?string $triggerType): void
    {
        $this->triggerType = $triggerType;
    }

    public function getTriggerDetail(): ?string
    {
        return $this->triggerDetail;
    }

    public function setTriggerDetail(?string $triggerDetail): void
    {
        $this->triggerDetail = $triggerDetail;
    }

    public function getTriggerUserId(): ?string
    {
        return $this->triggerUserId;
    }

    public function setTriggerUserId(?string $triggerUserId): void
    {
        $this->triggerUserId = $triggerUserId;
    }

    public function getTriggerUser(): ?UserEntity
    {
        return $this->triggerUser;
    }

    public function setTriggerUser(?UserEntity $triggerUser): void
    {
        $this->triggerUser = $triggerUser;
    }

    public function getErrorMessage(): ?string
    {
        return $this->errorMessage;
    }

    public function setErrorMessage(?string $errorMessage): void
    {
        $this->errorMessage = $errorMessage;
    }

    /**
     * @return array<string, mixed>|null
     */
    public function getFlowReplay(): ?array
    {
        return $this->flowReplay;
    }

    /**
     * @param array<string, mixed>|null $flowReplay
     */
    public function setFlowReplay(?array $flowReplay): void
    {
        $this->flowReplay = $flowReplay;
    }
}
