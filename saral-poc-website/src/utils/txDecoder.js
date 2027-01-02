const ERC20_SELECTORS = {
  a9059cbb: 'transfer',
  '095ea7b3': 'approve',
  '23b872dd': 'transferFrom',
}

function readAddressWord(hexArgs, wordIndex) {
  const start = wordIndex * 64
  const word = hexArgs.slice(start, start + 64)
  if (word.length < 64) return ''
  return `0x${word.slice(24)}`
}

function readUint256Word(hexArgs, wordIndex) {
  const start = wordIndex * 64
  const word = hexArgs.slice(start, start + 64)
  if (word.length < 64) return 0n
  try {
    return BigInt(`0x${word}`)
  } catch {
    return 0n
  }
}

export function decodeCalldataSummary(rawData) {
  const clean = String(rawData || '').trim()
  if (!clean || clean === '0x') {
    return { kind: 'native', label: 'Native transfer', isRisky: false }
  }
  const hex = clean.replace(/^0x/i, '').toLowerCase()
  if (hex.length < 8) {
    return { kind: 'unknown', label: 'Contract interaction', isRisky: false, dataPreview: clean }
  }
  const selector = hex.slice(0, 8)
  const args = hex.slice(8)
  const action = ERC20_SELECTORS[selector]

  if (action === 'transfer' && args.length >= 128) {
    const to = readAddressWord(args, 0)
    const amountRaw = readUint256Word(args, 1)
    return {
      kind: 'erc20_transfer',
      label: 'ERC-20 Token Transfer',
      isRisky: false,
      recipient: to,
      amountRaw: amountRaw.toString(),
    }
  }
  if (action === 'approve' && args.length >= 128) {
    const spender = readAddressWord(args, 0)
    const allowanceRaw = readUint256Word(args, 1)
    const isUnlimited = allowanceRaw >= 2n ** 255n
    return {
      kind: 'erc20_approve',
      label: isUnlimited ? 'Unlimited Token Approval' : 'ERC-20 Token Approval',
      isRisky: isUnlimited,
      spender,
      amountRaw: isUnlimited ? 'Unlimited (MAX_UINT256)' : allowanceRaw.toString(),
    }
  }
  if (action === 'transferFrom' && args.length >= 192) {
    const from = readAddressWord(args, 0)
    const to = readAddressWord(args, 1)
    const amountRaw = readUint256Word(args, 2)
    return {
      kind: 'erc20_transferFrom',
      label: 'ERC-20 Transfer From',
      isRisky: true,
      from,
      recipient: to,
      amountRaw: amountRaw.toString(),
    }
  }

  return {
    kind: 'contract_call',
    label: `Contract Interaction (0x${selector})`,
    isRisky: false,
    dataPreview: clean.length > 160 ? `${clean.slice(0, 160)}…` : clean,
  }
}

function formatWeiToEther(wei) {
  const base = 10n ** 18n
  const whole = wei / base
  const frac = wei % base
  if (frac === 0n) return whole.toString()
  const fracStr = frac.toString().padStart(18, '0').replace(/0+$/, '').slice(0, 8)
  return fracStr ? `${whole}.${fracStr}` : whole.toString()
}

export function formatGasFeeEstimate({ gasHex, gasPriceHex, ticker = 'ETH' }) {
  try {
    const gas = BigInt(gasHex || '0x0')
    const gasPrice = BigInt(gasPriceHex || '0x0')
    const totalWei = gas * gasPrice
    if (totalWei <= 0n) return 'Estimated on approve'
    return `~${formatWeiToEther(totalWei)} ${ticker}`
  } catch {
    return 'Estimated on approve'
  }
}
