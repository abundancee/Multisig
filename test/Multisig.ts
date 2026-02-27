import { expect } from "chai";
import { ethers } from "hardhat";
import { SignerWithAddress } from "@nomicfoundation/hardhat-ethers/signers";
import { Multisig } from "../typechain-types";

describe("Multisig Contract", function () {
    let multisig: Multisig;
    let admin1: SignerWithAddress;
    let admin2: SignerWithAddress;
    let admin3: SignerWithAddress;
    let nonAdmin: SignerWithAddress;
    let recipient: SignerWithAddress;

    beforeEach(async function () {
        [admin1, admin2, admin3, nonAdmin, recipient] = await ethers.getSigners();

        const MultisigFactory = await ethers.getContractFactory("Multisig");
        multisig = await MultisigFactory.deploy([
            admin1.address,
            admin2.address,
            admin3.address
        ]);
        await multisig.waitForDeployment();
    });

    describe("Deployment", function () {
        it("Should set the correct admins", async function () {
            expect(await multisig.admins(0)).to.equal(admin1.address);
            expect(await multisig.admins(1)).to.equal(admin2.address);
            expect(await multisig.admins(2)).to.equal(admin3.address);
        });

        it("Should mark admins correctly in isAdmin mapping", async function () {
            expect(await multisig.isAdmin(admin1.address)).to.be.true;
            expect(await multisig.isAdmin(admin2.address)).to.be.true;
            expect(await multisig.isAdmin(admin3.address)).to.be.true;
            expect(await multisig.isAdmin(nonAdmin.address)).to.be.false;
        });

        it("Should revert if admin is zero address", async function () {
            const MultisigFactory = await ethers.getContractFactory("Multisig");
            await expect(
                MultisigFactory.deploy([
                    admin1.address,
                    ethers.ZeroAddress,
                    admin3.address
                ])
            ).to.be.revertedWith("Invalid admin");
        });

        it("Should revert if duplicate admins are provided", async function () {
            const MultisigFactory = await ethers.getContractFactory("Multisig");
            await expect(
                MultisigFactory.deploy([
                    admin1.address,
                    admin1.address,
                    admin3.address
                ])
            ).to.be.revertedWith("Duplicate admin");
        });
    });

    describe("Deposit Functionality", function () {
        it("Should accept deposits via deposit function", async function () {
            const depositAmount = ethers.parseEther("1.0");
            await expect(
                multisig.connect(admin1).deposit({ value: depositAmount })
            ).to.changeEtherBalance(multisig, depositAmount);
        });

        it("Should accept deposits via receive function", async function () {
            const depositAmount = ethers.parseEther("2.0");
            await expect(
                admin1.sendTransaction({
                    to: await multisig.getAddress(),
                    value: depositAmount
                })
            ).to.changeEtherBalance(multisig, depositAmount);
        });
    });

    describe("Submit Transaction", function () {
        beforeEach(async function () {
            // Fund the multisig contract
            await multisig.connect(admin1).deposit({ value: ethers.parseEther("5.0") });
        });

        it("Should allow admin to submit a transaction", async function () {
            const value = ethers.parseEther("1.0");
            await multisig.connect(admin1).submitTransaction(
                recipient.address,
                value,
                "0x"
            );

            const tx = await multisig.transactions(0);
            expect(tx.to).to.equal(recipient.address);
            expect(tx.value).to.equal(value);
            expect(tx.executed).to.be.false;
            expect(tx.confirmations).to.equal(1); // Auto-approved by submitter
        });

        it("Should auto-approve transaction by submitter", async function () {
            const value = ethers.parseEther("1.0");
            await multisig.connect(admin1).submitTransaction(
                recipient.address,
                value,
                "0x"
            );

            expect(await multisig.confirmations(0, admin1.address)).to.be.true;
        });

        it("Should revert if non-admin tries to submit", async function () {
            const value = ethers.parseEther("1.0");
            await expect(
                multisig.connect(nonAdmin).submitTransaction(
                    recipient.address,
                    value,
                    "0x"
                )
            ).to.be.revertedWith("Not admin");
        });

        it("Should revert if recipient is zero address", async function () {
            const value = ethers.parseEther("1.0");
            await expect(
                multisig.connect(admin1).submitTransaction(
                    ethers.ZeroAddress,
                    value,
                    "0x"
                )
            ).to.be.revertedWith("Invalid recipient");
        });
    });

    describe("Approve Transaction", function () {
        beforeEach(async function () {
            await multisig.connect(admin1).deposit({ value: ethers.parseEther("5.0") });
            await multisig.connect(admin1).submitTransaction(
                recipient.address,
                ethers.parseEther("1.0"),
                "0x"
            );
        });

        it("Should allow admin to approve a transaction", async function () {
            await multisig.connect(admin2).approveTransaction(0);
            
            expect(await multisig.confirmations(0, admin2.address)).to.be.true;
            const tx = await multisig.transactions(0);
            expect(tx.confirmations).to.equal(2);
        });

        it("Should execute transaction when 2 approvals are reached", async function () {
            const initialBalance = await ethers.provider.getBalance(recipient.address);
            
            await multisig.connect(admin2).approveTransaction(0);
            
            const tx = await multisig.transactions(0);
            expect(tx.executed).to.be.true;
            
            const finalBalance = await ethers.provider.getBalance(recipient.address);
            expect(finalBalance - initialBalance).to.equal(ethers.parseEther("1.0"));
        });

        it("Should revert if non-admin tries to approve", async function () {
            await expect(
                multisig.connect(nonAdmin).approveTransaction(0)
            ).to.be.revertedWith("Not admin");
        });

        it("Should revert if admin tries to approve twice", async function () {
            await expect(
                multisig.connect(admin1).approveTransaction(0)
            ).to.be.revertedWith("Already approved");
        });

        it("Should revert if trying to approve invalid tx index", async function () {
            await expect(
                multisig.connect(admin2).approveTransaction(999)
            ).to.be.revertedWith("Invalid tx");
        });

        it("Should revert if trying to approve already executed transaction", async function () {
            await multisig.connect(admin2).approveTransaction(0);
            
            // Transaction should be executed now
            const tx = await multisig.transactions(0);
            expect(tx.executed).to.be.true;

            // Try to approve again with third admin
            await expect(
                multisig.connect(admin3).approveTransaction(0)
            ).to.be.revertedWith("Already executed");
        });
    });

    describe("Multiple Transactions", function () {
        beforeEach(async function () {
            await multisig.connect(admin1).deposit({ value: ethers.parseEther("10.0") });
        });

        it("Should handle multiple pending transactions", async function () {
            await multisig.connect(admin1).submitTransaction(
                recipient.address,
                ethers.parseEther("1.0"),
                "0x"
            );
            
            await multisig.connect(admin2).submitTransaction(
                recipient.address,
                ethers.parseEther("2.0"),
                "0x"
            );

            expect((await multisig.transactions(0)).value).to.equal(ethers.parseEther("1.0"));
            expect((await multisig.transactions(1)).value).to.equal(ethers.parseEther("2.0"));
        });

        it("Should execute transactions independently", async function () {
            await multisig.connect(admin1).submitTransaction(
                recipient.address,
                ethers.parseEther("1.0"),
                "0x"
            );
            
            await multisig.connect(admin2).submitTransaction(
                recipient.address,
                ethers.parseEther("2.0"),
                "0x"
            );

            // Execute first transaction
            await multisig.connect(admin2).approveTransaction(0);
            expect((await multisig.transactions(0)).executed).to.be.true;
            expect((await multisig.transactions(1)).executed).to.be.false;

            // Execute second transaction
            await multisig.connect(admin3).approveTransaction(1);
            expect((await multisig.transactions(1)).executed).to.be.true;
        });
    });

    describe("Edge Cases", function () {
        beforeEach(async function () {
            await multisig.connect(admin1).deposit({ value: ethers.parseEther("10.0") });
        });

        it("Should revert if contract has insufficient balance", async function () {
            await multisig.connect(admin1).submitTransaction(
                recipient.address,
                ethers.parseEther("100.0"), // More than contract balance
                "0x"
            );

            await expect(
                multisig.connect(admin2).approveTransaction(0)
            ).to.be.revertedWith("Execution failed");
        });

        it("Should allow transaction with data parameter", async function () {
            const data = ethers.AbiCoder.defaultAbiCoder().encode(
                ["string"],
                ["Hello World"]
            );

            await multisig.connect(admin1).submitTransaction(
                recipient.address,
                ethers.parseEther("1.0"),
                data
            );

            const tx = await multisig.transactions(0);
            expect(tx.data).to.equal(data);
        });

        it("Should correctly track confirmations from different admins", async function () {
            await multisig.connect(admin1).submitTransaction(
                recipient.address,
                ethers.parseEther("1.0"),
                "0x"
            );

            expect(await multisig.confirmations(0, admin1.address)).to.be.true;
            expect(await multisig.confirmations(0, admin2.address)).to.be.false;
            expect(await multisig.confirmations(0, admin3.address)).to.be.false;

            await multisig.connect(admin2).approveTransaction(0);

            expect(await multisig.confirmations(0, admin2.address)).to.be.true;
        });
    });
});