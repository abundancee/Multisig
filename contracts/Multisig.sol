// SPDX-License-Identifier: MIT
pragma solidity ^0.8.3;

contract Multisig {

    address[3] public admins;
    mapping(address => bool) public isAdmin;
    mapping(uint256 => mapping(address => bool)) public confirmations;

    struct Transaction {
        address to;
        uint256 value;
        bytes data;
        bool executed;
        uint256 confirmations;
    }

    Transaction[] public transactions;

    constructor(address[3] memory _admins) {
        for (uint256 i = 0; i < 3; i++) {
            address admin = _admins[i];
            require(admin != address(0), "Invalid admin");
            require(!isAdmin[admin], "Duplicate admin");

            isAdmin[admin] = true;
            admins[i] = admin;
        }
    }

    function deposit() external payable {}
    receive() external payable {}

    function submitTransaction(address _to, uint256 _value, bytes memory _data) public onlyAdmin {
        require(_to != address(0), "Invalid recipient");
        transactions.push(
            Transaction({
                to: _to,
                value: _value,
                data: _data,
                executed: false,
                confirmations: 0
            })
        );

        uint256 txIndex = transactions.length - 1;

        approveTransaction(txIndex); // auto approve
    }

    function approveTransaction(uint256 _txIndex) public onlyAdmin {

        require(_txIndex < transactions.length, "Invalid tx");
        require(!transactions[_txIndex].executed, "Already executed");
        require(!confirmations[_txIndex][msg.sender], "Already approved");

        confirmations[_txIndex][msg.sender] = true;
        transactions[_txIndex].confirmations++;

        if (transactions[_txIndex].confirmations >= 2) {
            executeTransaction(_txIndex);
        }
    }

    function executeTransaction(uint256 _txIndex) internal {

        Transaction storage transaction = transactions[_txIndex];

        require(!transaction.executed, "Already executed");
        require(transaction.confirmations >= 2, "Need 2 approvals");

        transaction.executed = true;

        (bool success, ) = transaction.to.call{value: transaction.value}(
            transaction.data
        );

        require(success, "Execution failed");
    }

    modifier onlyAdmin() {
        require(isAdmin[msg.sender], "Not admin");
        _;
    }
}