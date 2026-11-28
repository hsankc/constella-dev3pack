use anchor_lang::prelude::*;
use solana_poseidon::{hashv, Endianness, Parameters};

declare_id!("2KdfdPVXn4pjwe6odJuq7U17PjFHPsy5C2xbEhbrpA5M");

#[program]
pub mod constella {
    use super::*;

    pub fn initialize(ctx: Context<Initialize>, operator: Pubkey) -> Result<()> {
        ctx.accounts.config.operator = operator;
        Ok(())
    }

    pub fn register_capsule(ctx: Context<Register>, listing: Listing) -> Result<()> {
        store(
            &mut ctx.accounts.config,
            &mut ctx.accounts.capsule,
            ctx.accounts.owner.key(),
            listing,
        )
    }

    pub fn anchor_capsule(
        ctx: Context<AnchorCapsule>,
        listing: Listing,
        owner: Pubkey,
    ) -> Result<()> {
        store(
            &mut ctx.accounts.config,
            &mut ctx.accounts.capsule,
            owner,
            listing,
        )
    }

    pub fn revoke_listing(ctx: Context<Revoke>) -> Result<()> {
        ctx.accounts.capsule.active = false;
        emit!(CapsuleRevoked {
            capsule: ctx.accounts.capsule.key(),
            owner: ctx.accounts.owner.key()
        });
        Ok(())
    }

    pub fn grant_access(
        ctx: Context<Grant>,
        buyer: Pubkey,
        payment: [u8; 64],
        paid: u64,
    ) -> Result<()> {
        let capsule = &ctx.accounts.capsule;
        require!(capsule.active, RegistryError::Inactive);
        require!(paid >= capsule.listing.price, RegistryError::Underpayment);
        let access = &mut ctx.accounts.access;
        access.set_inner(AccessGrant {
            buyer,
            capsule: capsule.key(),
            license_hash: capsule.listing.license_hash,
            payment,
            paid,
            slot: Clock::get()?.slot,
        });
        let contributors = (u128::from(paid) * 85 / 100) as u64;
        let protocol = paid / 10;
        let agent = paid - contributors - protocol;
        ctx.accounts.payout.set_inner(Payout {
            buyer,
            capsule: capsule.key(),
            sale: paid,
            contributors,
            protocol,
            agent,
        });
        ctx.accounts.config.access_count += 1;
        ctx.accounts.config.payout_count += 1;
        emit!(AccessGranted {
            capsule: capsule.key(),
            buyer,
            paid,
            payment
        });
        emit!(PayoutRecorded {
            capsule: capsule.key(),
            buyer,
            contributors,
            protocol,
            agent
        });
        Ok(())
    }

    pub fn verify_poseidon_commitment(
        _ctx: Context<Verify>,
        inputs: [[u8; 32]; 5],
        expected: [u8; 32],
    ) -> Result<()> {
        let actual = commitment(&inputs)?;
        require!(actual == expected, RegistryError::BadCommitment);
        Ok(())
    }

    pub fn poseidon_commitment(_ctx: Context<Verify>, inputs: [[u8; 32]; 5]) -> Result<[u8; 32]> {
        commitment(&inputs)
    }
}

fn commitment(inputs: &[[u8; 32]; 5]) -> Result<[u8; 32]> {
    let fields = inputs.each_ref().map(|v| v.as_slice());
    Ok(hashv(Parameters::Bn254X5, Endianness::BigEndian, &fields)
        .map_err(|_| error!(RegistryError::BadCommitment))?
        .to_bytes())
}

fn store(
    config: &mut Account<Config>,
    capsule: &mut Account<Capsule>,
    owner: Pubkey,
    listing: Listing,
) -> Result<()> {
    require!(listing.price > 0, RegistryError::InvalidPrice);
    let price = listing.price;
    capsule.set_inner(Capsule {
        owner,
        listing,
        active: true,
        slot: Clock::get()?.slot,
    });
    config.capsule_count += 1;
    emit!(CapsuleListed {
        capsule: capsule.key(),
        owner,
        price
    });
    Ok(())
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(constraint = program.programdata_address()? == Some(program_data.key()))]
    pub program: Program<'info, crate::program::Constella>,
    #[account(constraint = program_data.upgrade_authority_address == Some(authority.key()))]
    pub program_data: Account<'info, ProgramData>,
    #[account(init, payer = authority, space = 8 + Config::INIT_SPACE, seeds = [b"config"], bump)]
    pub config: Account<'info, Config>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(listing: Listing)]
pub struct Register<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(mut, seeds = [b"config"], bump)]
    pub config: Account<'info, Config>,
    #[account(init, payer = owner, space = 8 + Capsule::INIT_SPACE, seeds = [b"capsule", listing.id.as_ref()], bump)]
    pub capsule: Account<'info, Capsule>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(listing: Listing)]
pub struct AnchorCapsule<'info> {
    #[account(mut)]
    pub operator: Signer<'info>,
    #[account(mut, seeds = [b"config"], bump, has_one = operator)]
    pub config: Account<'info, Config>,
    #[account(init, payer = operator, space = 8 + Capsule::INIT_SPACE, seeds = [b"capsule", listing.id.as_ref()], bump)]
    pub capsule: Account<'info, Capsule>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Revoke<'info> {
    pub owner: Signer<'info>,
    #[account(mut, has_one = owner)]
    pub capsule: Account<'info, Capsule>,
}

#[derive(Accounts)]
#[instruction(buyer: Pubkey)]
pub struct Grant<'info> {
    #[account(mut)]
    pub operator: Signer<'info>,
    #[account(mut, seeds = [b"config"], bump, has_one = operator)]
    pub config: Account<'info, Config>,
    pub capsule: Account<'info, Capsule>,
    #[account(init, payer = operator, space = 8 + AccessGrant::INIT_SPACE, seeds = [b"access", capsule.key().as_ref(), buyer.as_ref()], bump)]
    pub access: Account<'info, AccessGrant>,
    #[account(init, payer = operator, space = 8 + Payout::INIT_SPACE, seeds = [b"payout", capsule.key().as_ref(), buyer.as_ref()], bump)]
    pub payout: Account<'info, Payout>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Verify {}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, InitSpace)]
pub struct Listing {
    pub id: [u8; 32],
    pub metadata_hash: [u8; 32],
    pub commitment: [u8; 32],
    pub license_hash: [u8; 32],
    pub price: u64,
}
#[account]
#[derive(InitSpace)]
pub struct Config {
    pub operator: Pubkey,
    pub capsule_count: u64,
    pub access_count: u64,
    pub payout_count: u64,
}
#[account]
#[derive(InitSpace)]
pub struct Capsule {
    pub owner: Pubkey,
    pub listing: Listing,
    pub active: bool,
    pub slot: u64,
}
#[account]
#[derive(InitSpace)]
pub struct AccessGrant {
    pub buyer: Pubkey,
    pub capsule: Pubkey,
    pub license_hash: [u8; 32],
    pub payment: [u8; 64],
    pub paid: u64,
    pub slot: u64,
}
#[account]
#[derive(InitSpace)]
pub struct Payout {
    pub buyer: Pubkey,
    pub capsule: Pubkey,
    pub sale: u64,
    pub contributors: u64,
    pub protocol: u64,
    pub agent: u64,
}
#[event]
pub struct CapsuleListed {
    pub capsule: Pubkey,
    pub owner: Pubkey,
    pub price: u64,
}
#[event]
pub struct CapsuleRevoked {
    pub capsule: Pubkey,
    pub owner: Pubkey,
}
#[event]
pub struct AccessGranted {
    pub capsule: Pubkey,
    pub buyer: Pubkey,
    pub paid: u64,
    pub payment: [u8; 64],
}
#[event]
pub struct PayoutRecorded {
    pub capsule: Pubkey,
    pub buyer: Pubkey,
    pub contributors: u64,
    pub protocol: u64,
    pub agent: u64,
}
#[error_code]
pub enum RegistryError {
    InvalidPrice,
    BadCommitment,
    Inactive,
    Underpayment,
}
