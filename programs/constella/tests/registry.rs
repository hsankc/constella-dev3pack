use anchor_lang::{
    prelude::Pubkey,
    solana_program::{
        instruction::{AccountMeta, Instruction},
        system_program,
    },
    AccountDeserialize, InstructionData, ToAccountMetas,
};
use constella::{accounts, instruction, Listing};
use litesvm::LiteSVM;
use solana_keypair::Keypair;
use solana_message::{Message, VersionedMessage};
use solana_signer::Signer;
use solana_transaction::versioned::VersionedTransaction;

fn pda(seeds: &[&[u8]]) -> Pubkey {
    Pubkey::find_program_address(seeds, &constella::id()).0
}

fn send(
    vm: &mut LiteSVM,
    signer: &Keypair,
    accounts: Vec<AccountMeta>,
    data: Vec<u8>,
) -> Result<(), String> {
    vm.expire_blockhash();
    let ix = Instruction {
        program_id: constella::id(),
        accounts,
        data,
    };
    let message =
        Message::new_with_blockhash(&[ix], Some(&signer.pubkey()), &vm.latest_blockhash());
    let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(message), &[signer]).unwrap();
    vm.send_transaction(tx)
        .map(|_| ())
        .map_err(|e| e.meta.logs.join("\n"))
}

#[test]
fn registry_lifecycle() {
    let mut vm = LiteSVM::new();
    let program = constella::id();
    vm.add_program_from_file(
        program,
        concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../target/deploy/constella.so"
        ),
    )
    .unwrap();
    let operator = Keypair::new();
    let owner = Keypair::new();
    for user in [&operator, &owner] {
        vm.airdrop(&user.pubkey(), 2_000_000_000).unwrap();
    }
    // LiteSVM installs an immutable program. Assign a test upgrade authority
    // in the existing loader-v3 ProgramData header to exercise initialization.
    let loader = vm.get_account(&program).unwrap().owner;
    let program_data = Pubkey::find_program_address(&[program.as_ref()], &loader).0;
    let mut data = vm.get_account(&program_data).unwrap();
    data.data[12] = 1;
    data.data[13..45].copy_from_slice(operator.pubkey().as_ref());
    vm.set_account(program_data, data).unwrap();
    let config = pda(&[b"config"]);
    let system_program = system_program::ID;
    let init = accounts::Initialize {
        authority: operator.pubkey(),
        program,
        program_data,
        config,
        system_program,
    };
    send(
        &mut vm,
        &operator,
        init.to_account_metas(None),
        instruction::Initialize {
            operator: operator.pubkey(),
        }
        .data(),
    )
    .unwrap();

    let listing = Listing {
        id: [11; 32],
        metadata_hash: [2; 32],
        license_hash: [3; 32],
        commitment: [4; 32],
        price: 1000,
    };
    let capsule = pda(&[b"capsule", &listing.id]);
    let reg = accounts::Register {
        owner: owner.pubkey(),
        config,
        capsule,
        system_program,
    };
    let register = instruction::RegisterCapsule {
        listing: listing.clone(),
    }
    .data();
    send(
        &mut vm,
        &owner,
        reg.to_account_metas(None),
        register.clone(),
    )
    .unwrap();
    assert!(send(&mut vm, &owner, reg.to_account_metas(None), register).is_err());
    let buyer = Pubkey::new_unique();
    let access = pda(&[b"access", capsule.as_ref(), buyer.as_ref()]);
    let payout = pda(&[b"payout", capsule.as_ref(), buyer.as_ref()]);
    let grant = |signer| {
        accounts::Grant {
            operator: signer,
            config,
            capsule,
            access,
            payout,
            system_program,
        }
        .to_account_metas(None)
    };
    let sale = |paid| {
        instruction::GrantAccess {
            buyer,
            payment: [17; 64],
            paid,
        }
        .data()
    };
    assert!(send(&mut vm, &owner, grant(owner.pubkey()), sale(1000))
        .unwrap_err()
        .contains("ConstraintHasOne"));
    assert!(
        send(&mut vm, &operator, grant(operator.pubkey()), sale(999))
            .unwrap_err()
            .contains("Underpayment")
    );
    send(&mut vm, &operator, grant(operator.pubkey()), sale(1001)).unwrap();
    assert!(send(&mut vm, &operator, grant(operator.pubkey()), sale(1001)).is_err());
    let record = vm.get_account(&payout).unwrap();
    let paid = constella::Payout::try_deserialize(&mut record.data.as_slice()).unwrap();
    assert_eq!(
        (paid.contributors, paid.protocol, paid.agent),
        (850, 100, 51)
    );
    let revoke = |signer| {
        accounts::Revoke {
            owner: signer,
            capsule,
        }
        .to_account_metas(None)
    };
    assert!(send(
        &mut vm,
        &operator,
        revoke(operator.pubkey()),
        instruction::RevokeListing {}.data()
    )
    .is_err());
    send(
        &mut vm,
        &owner,
        revoke(owner.pubkey()),
        instruction::RevokeListing {}.data(),
    )
    .unwrap();
    let mut inputs = [[0u8; 32]; 5];
    for (i, field) in inputs.iter_mut().enumerate() {
        field[31] = (i + 1) as u8;
    }
    let expected = [
        13, 171, 148, 73, 228, 161, 57, 138, 21, 34, 76, 11, 21, 164, 157, 89, 139, 33, 116, 211,
        5, 163, 22, 201, 24, 18, 95, 143, 238, 177, 35, 192,
    ];
    let verify = |expected| instruction::VerifyPoseidonCommitment { inputs, expected }.data();
    send(&mut vm, &owner, vec![], verify(expected)).unwrap();
    assert!(send(&mut vm, &owner, vec![], verify([0; 32]))
        .unwrap_err()
        .contains("BadCommitment"));
}
