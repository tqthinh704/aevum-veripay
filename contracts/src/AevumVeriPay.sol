// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/**
 * @title ItUSD8
 * @notice Minimal ERC-20 + front-run-proof EIP-3009 interface matching tUSD8 on QDay Aevum Testnet (44005).
 */
interface ItUSD8 {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 value) external returns (bool);
    function transferFrom(address from, address to, uint256 value) external returns (bool);
    function receiveWithAuthorization(
        address from,
        address to,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external;
}

/**
 * @title AevumVeriPay
 * @notice Confirmation of Payee (CoP) registry, programmable tUSD8 invoicing & time-locked escrow,
 *         front-run-proof gasless EIP-3009 receiveWithAuthorization settlement, and least-privilege
 *         Scoped AI Agent Spending Mandates for QDay Aevum Testnet (EVM shanghai).
 */
contract AevumVeriPay {
    enum InvoiceStatus {
        OPEN,
        ESCROWED,
        SETTLED,
        DISPUTED,
        REFUNDED,
        CANCELLED
    }

    struct PayeeProfile {
        address wallet;
        string handle;
        string displayName;
        uint64 updatedAt;
        bool exists;
    }

    struct Invoice {
        uint256 id;
        bytes32 handleHash;
        address payee;
        address payer;
        uint256 amount;
        uint64 createdAt;
        uint64 expiresAt;
        uint64 escrowReleaseAt;
        uint64 escrowReleaseWindow;
        bool useEscrow;
        InvoiceStatus status;
        string memo;
    }

    struct AgentMandate {
        uint256 id;
        address owner;
        address agent;
        uint256 maxPerTx;
        uint256 maxTotalSpend;
        uint256 spent;
        uint64 expiresAt;
        bytes32 allowedPayeeHandleHash; // bytes32(0) = any registered CoP handle
        bool active;
    }

    ItUSD8 public immutable token;
    uint256 public nextInvoiceId = 1;
    uint256 public nextMandateId = 1;

    mapping(bytes32 => PayeeProfile) private _payees;
    mapping(address => bytes32) public walletToHandleHash;
    mapping(uint256 => Invoice) private _invoices;
    mapping(uint256 => AgentMandate) private _mandates;

    uint256 private _locked = 1;

    error ZeroAddress();
    error InvalidAmount();
    error InvalidHandle();
    error HandleTaken();
    error PayeeNotFound();
    error PayeeMismatch(address expected, address actual);
    error InvoiceNotFound();
    error InvalidStatus(InvoiceStatus current);
    error InvoiceExpired();
    error InvalidNonce(bytes32 expected, bytes32 provided);
    error Unauthorized();
    error EscrowWindowActive(uint64 releaseAt);
    error TransferFailed();
    error ReentrantCall();
    error InvalidMandateParams();
    error MandateNotFound();
    error MandateRevoked();
    error MandateExpired(uint64 expiresAt);
    error PerTxLimitExceeded(uint256 amount, uint256 maxPerTx);
    error BudgetExceeded(uint256 projected, uint256 maxTotalSpend);
    error PayeeNotAllowed(bytes32 allowed, bytes32 actual);

    event PayeeRegistered(bytes32 indexed handleHash, address indexed wallet, string handle, string displayName);
    event PayeeWalletUpdated(bytes32 indexed handleHash, address indexed oldWallet, address indexed newWallet);
    event InvoiceCreated(
        uint256 indexed invoiceId,
        bytes32 indexed handleHash,
        address indexed payee,
        uint256 amount,
        bool useEscrow,
        uint64 expiresAt,
        string memo
    );
    event InvoicePaid(
        uint256 indexed invoiceId,
        address indexed payer,
        address indexed payee,
        uint256 amount,
        bool gasless,
        InvoiceStatus newStatus
    );
    event EscrowReleased(uint256 indexed invoiceId, address indexed payee, uint256 amount, address triggeredBy);
    event EscrowDisputed(uint256 indexed invoiceId, address indexed payer);
    event EscrowRefunded(uint256 indexed invoiceId, address indexed payer, uint256 amount, address triggeredBy);
    event InvoiceCancelled(uint256 indexed invoiceId, address indexed payee);

    event AgentMandateGranted(
        uint256 indexed mandateId,
        address indexed owner,
        address indexed agent,
        uint256 maxPerTx,
        uint256 maxTotalSpend,
        uint64 expiresAt,
        bytes32 allowedPayeeHandleHash
    );
    event AgentMandateRevoked(uint256 indexed mandateId, address indexed owner);
    event AgentInvoicePaid(
        uint256 indexed mandateId,
        uint256 indexed invoiceId,
        address indexed agent,
        address owner,
        address payee,
        uint256 amount,
        InvoiceStatus newStatus
    );

    modifier nonReentrant() {
        if (_locked != 1) revert ReentrantCall();
        _locked = 2;
        _;
        _locked = 1;
    }

    constructor(address tUsd8Address) {
        if (tUsd8Address == address(0)) revert ZeroAddress();
        token = ItUSD8(tUsd8Address);
    }

    function computeHandleHash(string calldata handle) external pure returns (bytes32) {
        return keccak256(bytes(handle));
    }

    /**
     * @notice Deterministic invoice-bound EIP-3009 nonce preventing front-running and cross-invoice replay.
     */
    function authorizationNonce(uint256 invoiceId) public view returns (bytes32) {
        return keccak256(abi.encodePacked(address(this), block.chainid, invoiceId));
    }

    /**
     * @notice Register a human-readable payment handle for Confirmation of Payee (CoP).
     */
    function registerPayee(
        bytes32 handleHash,
        string calldata handle,
        string calldata displayName
    ) external {
        if (handleHash == bytes32(0) || bytes(handle).length == 0 || bytes(displayName).length == 0) {
            revert InvalidHandle();
        }
        if (handleHash != keccak256(bytes(handle))) revert InvalidHandle();
        if (_payees[handleHash].exists) revert HandleTaken();

        _payees[handleHash] = PayeeProfile({
            wallet: msg.sender,
            handle: handle,
            displayName: displayName,
            updatedAt: uint64(block.timestamp),
            exists: true
        });
        if (walletToHandleHash[msg.sender] == bytes32(0)) {
            walletToHandleHash[msg.sender] = handleHash;
        }

        emit PayeeRegistered(handleHash, msg.sender, handle, displayName);
    }

    /**
     * @notice Rotate payee wallet while maintaining CoP handle identity.
     */
    function updatePayeeWallet(bytes32 handleHash, address newWallet) external {
        if (newWallet == address(0)) revert ZeroAddress();
        PayeeProfile storage p = _payees[handleHash];
        if (!p.exists) revert PayeeNotFound();
        if (p.wallet != msg.sender) revert Unauthorized();

        address oldWallet = p.wallet;
        p.wallet = newWallet;
        p.updatedAt = uint64(block.timestamp);
        if (walletToHandleHash[oldWallet] == handleHash) {
            delete walletToHandleHash[oldWallet];
        }
        if (walletToHandleHash[newWallet] == bytes32(0)) {
            walletToHandleHash[newWallet] = handleHash;
        }
        emit PayeeWalletUpdated(handleHash, oldWallet, newWallet);
    }

    function verifyPayee(
        bytes32 handleHash,
        address expectedWallet
    ) external view returns (bool matched, address registeredWallet, string memory displayName) {
        PayeeProfile storage p = _payees[handleHash];
        if (!p.exists) {
            return (false, address(0), "");
        }
        return (p.wallet == expectedWallet, p.wallet, p.displayName);
    }

    function getPayee(bytes32 handleHash) external view returns (PayeeProfile memory) {
        return _payees[handleHash];
    }

    /**
     * @notice Create a verifiable invoice bound to a registered CoP handle.
     */
    function createInvoice(
        bytes32 handleHash,
        uint256 amount,
        uint64 expiresAt,
        uint64 escrowReleaseWindow,
        bool useEscrow,
        string calldata memo
    ) external returns (uint256 invoiceId) {
        if (amount == 0) revert InvalidAmount();
        PayeeProfile storage p = _payees[handleHash];
        if (!p.exists) revert PayeeNotFound();
        if (p.wallet != msg.sender) revert Unauthorized();
        if (expiresAt != 0 && expiresAt <= block.timestamp) revert InvoiceExpired();

        invoiceId = nextInvoiceId++;
        _invoices[invoiceId] = Invoice({
            id: invoiceId,
            handleHash: handleHash,
            payee: msg.sender,
            payer: address(0),
            amount: amount,
            createdAt: uint64(block.timestamp),
            expiresAt: expiresAt,
            escrowReleaseAt: 0,
            escrowReleaseWindow: escrowReleaseWindow,
            useEscrow: useEscrow,
            status: InvoiceStatus.OPEN,
            memo: memo
        });

        emit InvoiceCreated(invoiceId, handleHash, msg.sender, amount, useEscrow, expiresAt, memo);
    }

    function getInvoice(uint256 invoiceId) external view returns (Invoice memory) {
        if (_invoices[invoiceId].id == 0) revert InvoiceNotFound();
        return _invoices[invoiceId];
    }

    /**
     * @notice Standard ERC-20 payment enforcing Confirmation of Payee (expectedPayee == invoice.payee).
     */
    function payInvoice(uint256 invoiceId, address expectedPayee) external nonReentrant {
        Invoice storage inv = _validateOpenInvoice(invoiceId, expectedPayee);
        inv.payer = msg.sender;

        if (inv.useEscrow) {
            inv.status = InvoiceStatus.ESCROWED;
            inv.escrowReleaseAt = uint64(block.timestamp) + inv.escrowReleaseWindow;
            bool ok = token.transferFrom(msg.sender, address(this), inv.amount);
            if (!ok) revert TransferFailed();
        } else {
            inv.status = InvoiceStatus.SETTLED;
            bool ok = token.transferFrom(msg.sender, inv.payee, inv.amount);
            if (!ok) revert TransferFailed();
        }

        emit InvoicePaid(invoiceId, msg.sender, inv.payee, inv.amount, false, inv.status);
    }

    /**
     * @notice Front-run-proof gasless EIP-3009 payment using receiveWithAuthorization(from, to=this, ...).
     * @dev Requires nonce == authorizationNonce(invoiceId), binding the signature strictly to this invoice.
     */
    function payInvoiceWithAuthorization(
        uint256 invoiceId,
        address expectedPayee,
        address payer,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external nonReentrant {
        if (payer == address(0)) revert ZeroAddress();
        bytes32 expectedNonce = authorizationNonce(invoiceId);
        if (nonce != expectedNonce) revert InvalidNonce(expectedNonce, nonce);

        Invoice storage inv = _validateOpenInvoice(invoiceId, expectedPayee);
        inv.payer = payer;

        token.receiveWithAuthorization(
            payer,
            address(this),
            inv.amount,
            validAfter,
            validBefore,
            nonce,
            v,
            r,
            s
        );

        if (inv.useEscrow) {
            inv.status = InvoiceStatus.ESCROWED;
            inv.escrowReleaseAt = uint64(block.timestamp) + inv.escrowReleaseWindow;
        } else {
            inv.status = InvoiceStatus.SETTLED;
            bool ok = token.transfer(inv.payee, inv.amount);
            if (!ok) revert TransferFailed();
        }

        emit InvoicePaid(invoiceId, payer, inv.payee, inv.amount, true, inv.status);
    }

    /**
     * @notice Grant a least-privilege Scoped Spending Mandate to an autonomous AI agent.
     */
    function grantAgentMandate(
        address agent,
        uint256 maxPerTx,
        uint256 maxTotalSpend,
        uint64 expiresAt,
        bytes32 allowedPayeeHandleHash
    ) external returns (uint256 mandateId) {
        if (agent == address(0)) revert ZeroAddress();
        if (maxPerTx == 0 || maxTotalSpend == 0 || maxPerTx > maxTotalSpend) {
            revert InvalidMandateParams();
        }
        if (expiresAt != 0 && expiresAt <= block.timestamp) {
            revert MandateExpired(expiresAt);
        }
        if (allowedPayeeHandleHash != bytes32(0) && !_payees[allowedPayeeHandleHash].exists) {
            revert PayeeNotFound();
        }

        mandateId = nextMandateId++;
        _mandates[mandateId] = AgentMandate({
            id: mandateId,
            owner: msg.sender,
            agent: agent,
            maxPerTx: maxPerTx,
            maxTotalSpend: maxTotalSpend,
            spent: 0,
            expiresAt: expiresAt,
            allowedPayeeHandleHash: allowedPayeeHandleHash,
            active: true
        });

        emit AgentMandateGranted(
            mandateId,
            msg.sender,
            agent,
            maxPerTx,
            maxTotalSpend,
            expiresAt,
            allowedPayeeHandleHash
        );
    }

    /**
     * @notice Owner instant kill-switch revoking an AI agent mandate on-chain.
     */
    function revokeAgentMandate(uint256 mandateId) external {
        AgentMandate storage m = _mandates[mandateId];
        if (m.id == 0) revert MandateNotFound();
        if (msg.sender != m.owner) revert Unauthorized();
        m.active = false;
        emit AgentMandateRevoked(mandateId, msg.sender);
    }

    function getMandate(uint256 mandateId) external view returns (AgentMandate memory) {
        if (_mandates[mandateId].id == 0) revert MandateNotFound();
        return _mandates[mandateId];
    }

    /**
     * @notice Autonomous AI agent executes invoice settlement strictly within owner-enforced on-chain bounds.
     * @dev Enforces CoP match, per-tx cap, cumulative budget cap, expiry, revocation, and merchant allowlist.
     */
    function payInvoiceAsAgent(
        uint256 mandateId,
        uint256 invoiceId,
        address expectedPayee
    ) external nonReentrant {
        AgentMandate storage m = _mandates[mandateId];
        if (m.id == 0) revert MandateNotFound();
        if (msg.sender != m.agent) revert Unauthorized();
        if (!m.active) revert MandateRevoked();
        if (m.expiresAt != 0 && block.timestamp > m.expiresAt) revert MandateExpired(m.expiresAt);

        Invoice storage inv = _validateOpenInvoice(invoiceId, expectedPayee);
        if (inv.amount > m.maxPerTx) revert PerTxLimitExceeded(inv.amount, m.maxPerTx);
        uint256 projected = m.spent + inv.amount;
        if (projected > m.maxTotalSpend) revert BudgetExceeded(projected, m.maxTotalSpend);
        if (m.allowedPayeeHandleHash != bytes32(0) && inv.handleHash != m.allowedPayeeHandleHash) {
            revert PayeeNotAllowed(m.allowedPayeeHandleHash, inv.handleHash);
        }

        m.spent = projected;
        inv.payer = m.owner;

        if (inv.useEscrow) {
            inv.status = InvoiceStatus.ESCROWED;
            inv.escrowReleaseAt = uint64(block.timestamp) + inv.escrowReleaseWindow;
            bool ok = token.transferFrom(m.owner, address(this), inv.amount);
            if (!ok) revert TransferFailed();
        } else {
            inv.status = InvoiceStatus.SETTLED;
            bool ok = token.transferFrom(m.owner, inv.payee, inv.amount);
            if (!ok) revert TransferFailed();
        }

        emit AgentInvoicePaid(mandateId, invoiceId, m.agent, m.owner, inv.payee, inv.amount, inv.status);
        emit InvoicePaid(invoiceId, m.owner, inv.payee, inv.amount, false, inv.status);
    }

    /**
     * @notice Release escrowed funds to payee. Payer can release immediately; anyone can release after window ends.
     */
    function releaseEscrow(uint256 invoiceId) external nonReentrant {
        Invoice storage inv = _invoices[invoiceId];
        if (inv.id == 0) revert InvoiceNotFound();
        if (inv.status != InvoiceStatus.ESCROWED) revert InvalidStatus(inv.status);

        if (msg.sender != inv.payer && block.timestamp < inv.escrowReleaseAt) {
            revert EscrowWindowActive(inv.escrowReleaseAt);
        }

        inv.status = InvoiceStatus.SETTLED;
        bool ok = token.transfer(inv.payee, inv.amount);
        if (!ok) revert TransferFailed();

        emit EscrowReleased(invoiceId, inv.payee, inv.amount, msg.sender);
    }

    function disputeEscrow(uint256 invoiceId) external {
        Invoice storage inv = _invoices[invoiceId];
        if (inv.id == 0) revert InvoiceNotFound();
        if (inv.status != InvoiceStatus.ESCROWED) revert InvalidStatus(inv.status);
        if (msg.sender != inv.payer) revert Unauthorized();
        if (block.timestamp >= inv.escrowReleaseAt) revert EscrowWindowActive(inv.escrowReleaseAt);

        inv.status = InvoiceStatus.DISPUTED;
        emit EscrowDisputed(invoiceId, msg.sender);
    }

    function refundEscrow(uint256 invoiceId) external nonReentrant {
        Invoice storage inv = _invoices[invoiceId];
        if (inv.id == 0) revert InvoiceNotFound();
        if (inv.status != InvoiceStatus.ESCROWED && inv.status != InvoiceStatus.DISPUTED) {
            revert InvalidStatus(inv.status);
        }
        if (msg.sender != inv.payee) revert Unauthorized();

        inv.status = InvoiceStatus.REFUNDED;
        bool ok = token.transfer(inv.payer, inv.amount);
        if (!ok) revert TransferFailed();

        emit EscrowRefunded(invoiceId, inv.payer, inv.amount, msg.sender);
    }

    function cancelInvoice(uint256 invoiceId) external {
        Invoice storage inv = _invoices[invoiceId];
        if (inv.id == 0) revert InvoiceNotFound();
        if (inv.status != InvoiceStatus.OPEN) revert InvalidStatus(inv.status);
        if (msg.sender != inv.payee) revert Unauthorized();

        inv.status = InvoiceStatus.CANCELLED;
        emit InvoiceCancelled(invoiceId, msg.sender);
    }

    function _validateOpenInvoice(
        uint256 invoiceId,
        address expectedPayee
    ) internal view returns (Invoice storage inv) {
        inv = _invoices[invoiceId];
        if (inv.id == 0) revert InvoiceNotFound();
        if (inv.status != InvoiceStatus.OPEN) revert InvalidStatus(inv.status);
        if (inv.expiresAt != 0 && block.timestamp > inv.expiresAt) revert InvoiceExpired();
        if (inv.payee != expectedPayee) revert PayeeMismatch(expectedPayee, inv.payee);
    }
}
