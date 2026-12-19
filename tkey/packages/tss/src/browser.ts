import "./buffer-shim";

export * from "./index";
export { KEY_NOT_FOUND, KeyType, Point, ShareStore, bigIntReplacer, decrypt, encrypt } from "@tkey/common-types";
export { TorusStorageLayer } from "@tkey/storage-layer-torus";
export { WebStorageModule } from "@tkey/web-storage";
export { SecurityQuestionsModule } from "@tkey/security-questions";
export { ShareSerializationModule } from "@tkey/share-serialization";
export { SeedPhraseModule, MetamaskSeedPhraseFormat } from "@tkey/seed-phrase";
export { bytesToBase64, base64ToBytes, hexToBytes, bytesToHex, utf8ToBytes, bytesToUtf8 } from "@toruslabs/metadata-helpers";
export { Client as TSSClient, getDKLSCoeff, getDenormaliseCoeff, setupSockets } from "@toruslabs/tss-client";
export { default as dklsLib } from "@toruslabs/tss-dkls-lib";
export { default as BN } from "bn.js";
export { ec as EC } from "elliptic";
export { io } from "socket.io-client";
