import { Networks } from "@stellar/stellar-sdk";

/** Testnet only. Anything that would touch mainnet funds must refuse to run. */
export const NETWORK_PASSPHRASE = Networks.TESTNET;
export const RPC_URL = process.env.RPC_URL ?? "https://soroban-testnet.stellar.org";
export const HORIZON_URL = process.env.HORIZON_URL ?? "https://horizon-testnet.stellar.org";
export const FRIENDBOT_URL = "https://friendbot.stellar.org";
export const EXPLORER_URL = "https://stellar.expert/explorer/testnet";

/** Read-only mainnet RPC, used only for Reflector CLP/TRY prices. */
export const MAINNET_RPC_URL = process.env.MAINNET_RPC_URL;

export const TW_BASE_URL = process.env.TW_BASE_URL ?? "https://beta.api.trustlesswork.com";
/** V2 single-release escrow routes. The V1 fallback lives behind the same wrapper if needed. */
export const TW_SR_V2 = "/escrow/single-release/v2";

/** Circle testnet USDC. */
export const USDC_CODE = "USDC";
export const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
/** Stellar Asset Contract for testnet USDC (checked against Asset.contractId in tests). */
export const USDC_SAC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
export const USDC_DECIMALS = 7;

/** Fees, in basis points. TW takes 0.3% on release; the platform fee is ours. */
export const TW_FEE_BPS = 30n;
export const PLATFORM_FEE_BPS = 200n;

/** Reflector FX feeds. */
export const REFLECTOR_FX_TESTNET = "CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W";
export const REFLECTOR_FX_MAINNET = "CBKGPWGKSKZF52CFHMTRR23TBWTPMRDIYZ4O2P5VS65BMHYH4DXMCJZC";

export const explorerTx = (hash: string) => `${EXPLORER_URL}/tx/${hash}`;
export const explorerContract = (id: string) => `${EXPLORER_URL}/contract/${id}`;
export const explorerAccount = (id: string) => `${EXPLORER_URL}/account/${id}`;
