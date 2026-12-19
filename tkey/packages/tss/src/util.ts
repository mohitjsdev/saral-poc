import { Point } from "@tkey/common-types";
import { PointHex } from "@toruslabs/rss-client";
import BN from "bn.js";
import { curve, ec as EC } from "elliptic";

export type EllipticCurve = EC;
export type EllipticPoint = curve.base.BasePoint;

export function requireCurveOrder(ec: EllipticCurve): BN {
  if (!ec.n) {
    throw new Error("Curve order n is undefined");
  }
  return ec.n;
}

export const kCombinations = (s: number | number[], k: number): number[][] => {
  let set = s;
  if (typeof set === "number") {
    set = Array.from({ length: set }, (_, i) => i);
  }
  if (k > set.length || k <= 0) {
    return [];
  }

  if (k === set.length) {
    return [set];
  }

  if (k === 1) {
    return set.reduce((acc, cur) => [...acc, [cur]], [] as number[][]);
  }

  const combs: number[][] = [];
  let tailCombs: number[][] = [];

  for (let i = 0; i <= set.length - k + 1; i += 1) {
    tailCombs = kCombinations(set.slice(i + 1), k - 1);
    for (let j = 0; j < tailCombs.length; j += 1) {
      const tail = tailCombs[j];
      const elem = set[i];
      if (tail !== undefined && elem !== undefined) {
        combs.push([elem, ...tail]);
      }
    }
  }

  return combs;
};

export function generateSalt(ec: EllipticCurve): string {
  return ec.genKeyPair().getPrivate().toString("hex", 64);
}

export function getLagrangeCoeffs(ecCurve: EllipticCurve, _allIndexes: number[] | BN[], _myIndex: number | BN, _target: number | BN = 0): BN {
  const allIndexes: BN[] = _allIndexes.map((i) => new BN(i));
  const myIndex: BN = new BN(_myIndex);
  const target: BN = new BN(_target);
  let upper = new BN(1);
  let lower = new BN(1);
  for (let j = 0; j < allIndexes.length; j += 1) {
    const idx = allIndexes[j];
    if (idx !== undefined && myIndex.cmp(idx) !== 0) {
      let tempUpper = target.sub(idx);
      tempUpper = tempUpper.umod(ecCurve.curve.n);
      upper = upper.mul(tempUpper);
      upper = upper.umod(ecCurve.curve.n);
      let tempLower = myIndex.sub(idx);
      tempLower = tempLower.umod(ecCurve.curve.n);
      lower = lower.mul(tempLower).umod(ecCurve.curve.n);
    }
  }
  return upper.mul(lower.invm(ecCurve.curve.n)).umod(ecCurve.curve.n);
}

export function lagrangeInterpolation(ecCurve: EllipticCurve, shares: BN[], nodeIndex: BN[]): BN | null {
  if (shares.length !== nodeIndex.length) {
    return null;
  }
  let secret = new BN(0);
  for (let i = 0; i < shares.length; i += 1) {
    const shareI = shares[i];
    const indexI = nodeIndex[i];
    if (shareI === undefined || indexI === undefined) continue;
    let upper = new BN(1);
    let lower = new BN(1);
    for (let j = 0; j < shares.length; j += 1) {
      const indexJ = nodeIndex[j];
      if (i !== j && indexJ !== undefined) {
        upper = upper.mul(indexJ.neg());
        upper = upper.umod(ecCurve.curve.n);
        let temp = indexI.sub(indexJ);
        temp = temp.umod(ecCurve.curve.n);
        lower = lower.mul(temp).umod(ecCurve.curve.n);
      }
    }
    let delta = upper.mul(lower.invm(ecCurve.curve.n)).umod(ecCurve.curve.n);
    delta = delta.mul(shareI).umod(ecCurve.curve.n);
    secret = secret.add(delta);
  }
  return secret.umod(ecCurve.curve.n);
}

export function pointToHex(p: Point): PointHex {
  return {
    x: p.x.toString(16).padStart(64, "0"),
    y: p.y.toString(16).padStart(64, "0"),
  };
}

export function toEllipticPoint(p: Point, ec: EllipticCurve): EllipticPoint {
  return ec
    .keyFromPublic({
      x: p.x.toString(16).padStart(64, "0"),
      y: p.y.toString(16).padStart(64, "0"),
    })
    .getPublic();
}

export function fromEllipticPoint(ep: EllipticPoint): Point {
  return new Point(BigInt(`0x${ep.getX().toString(16)}`), BigInt(`0x${ep.getY().toString(16)}`));
}

export function getPubKeyPoint(s: BN, ec: EllipticCurve): Point {
  const p = (ec.g as EllipticPoint).mul(s);
  return fromEllipticPoint(p);
}

export function bnToBytes32(n: BN): Uint8Array {
  return new Uint8Array(n.toArray("be", 32));
}

export function bigIntToBN(v: bigint): BN {
  return new BN(v.toString(16), 16);
}

export function bnToBigInt(v: BN): bigint {
  return BigInt(`0x${v.toString(16)}`);
}

export const DELIMITERS = {
  Delimiter1: "\u001c",
  Delimiter2: "\u0015",
  Delimiter3: "\u0016",
  Delimiter4: "\u0017",
};

export function getExtendedVerifierId(verifierId: string, tssTag: string, tssNonce: number): string {
  return `${verifierId}${DELIMITERS.Delimiter2}${tssTag}${DELIMITERS.Delimiter3}${tssNonce}`;
}

export function getEd25519SeedStoreDomainKey(tssTag?: string): string {
  return tssTag ? `ed25519Seed/${tssTag}` : "ed25519Seed";
}
