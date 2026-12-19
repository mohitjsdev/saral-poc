// Command localdeploy deploys NodeList contracts onto a local Ganache RPC and initializes Epoch 1
// for all 3 clusters: foundation (local), public (cat2), and private (cat3).
package main

import (
	"context"
	"crypto/ecdsa"
	"flag"
	"fmt"
	"log"
	"math/big"
	"time"

	"github.com/ethereum/go-ethereum/accounts/abi/bind"
	ethCommon "github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/core/types"
	ethCrypto "github.com/ethereum/go-ethereum/crypto"
	"github.com/ethereum/go-ethereum/ethclient"
	nodelist "github.com/torusresearch/torus-node/solidity/goContracts"
)

const (
	foundationDeployerPrivHex = "2cc22a5c9b07f1286d7e708ea326b4a0ac18a70decfc320176cf5f103a5732ca"
	publicDeployerPrivHex     = "bee504c30fa61346211df674f0011450b21c37e8045c11aa0fe2609a0a75ad40"
	privateDeployerPrivHex    = "10677a6dbceebea8ed7803ce2bd4a89703b28582ced65b76e0c8db399ac89dfe"
)

type clusterSpec struct {
	name           string
	deployerPriv   string
	nodeAddresses  []string
}

var clusters = []clusterSpec{
	{
		name:         "foundation",
		deployerPriv: foundationDeployerPrivHex,
		nodeAddresses: []string{
			"0xff364b6b86ea5a4f59cc4989da23b833dac15304",
			"0xdc0dd04aac998e8aa9f2de236b3ba04ddafd26ca",
			"0x253db77f1ae216722b2f67f33ef3c8e00b2689e6",
			"0x271346169993368f94cb2c443b8b8cdbdd5edf04",
			"0xa0ae28ec27fea7a577b21330f6ce8ae45a55fe76",
		},
	},
	{
		name:         "public",
		deployerPriv: publicDeployerPrivHex,
		nodeAddresses: []string{
			"0x57e33bada3b63c95574270bb7b29342966483531",
			"0x703e6339fb6328413368a9ce46b0a2848dbce644",
			"0x79c8e7b50495b16a1d8ed6af7ea263b2d53112c9",
			"0x19572da1c1fa40aba94397fbb0262a86681deeec",
			"0x890862c7defb9c40558ac194563ed0a7aea11a4b",
		},
	},
	{
		name:         "private",
		deployerPriv: privateDeployerPrivHex,
		nodeAddresses: []string{
			"0x50ab6909a232ae0f60d14ba9fd62df08a0d20280",
			"0xb727c6afb0abdcca12d40f4491ba896f1730c9f6",
			"0x3fa6655027a60f57ff4ba949225bf1021ecd591d",
			"0x04d82c3f73466f17b1ff4b683106e506af38b915",
			"0xba2f54019fb3a1f1f9d46e7c6bed8688069c5ebf",
		},
	},
}

func waitForReceipt(ctx context.Context, client *ethclient.Client, txHash ethCommon.Hash) {
	for i := 0; i < 60; i++ {
		receipt, err := client.TransactionReceipt(ctx, txHash)
		if err == nil && receipt != nil {
			if receipt.Status != 1 {
				log.Fatalf("tx %s reverted", txHash.Hex())
			}
			return
		}
		time.Sleep(250 * time.Millisecond)
	}
	log.Fatalf("timed out waiting for tx %s", txHash.Hex())
}

func nextTransactOpts(ctx context.Context, client *ethclient.Client, privKey *ecdsa.PrivateKey, from ethCommon.Address) *bind.TransactOpts {
	nonce, err := client.PendingNonceAt(ctx, from)
	if err != nil {
		log.Fatalf("pending nonce: %v", err)
	}
	auth := bind.NewKeyedTransactor(privKey)
	auth.Nonce = new(big.Int).SetUint64(nonce)
	auth.Value = big.NewInt(0)
	auth.GasLimit = uint64(4700000)
	auth.GasPrice = big.NewInt(20000000000)
	return auth
}

func dialGanache(ctx context.Context, rpcURL string) *ethclient.Client {
	for i := 0; i < 30; i++ {
		client, err := ethclient.Dial(rpcURL)
		if err == nil {
			if _, blockErr := client.BlockByNumber(ctx, nil); blockErr == nil {
				return client
			}
			client.Close()
		}
		time.Sleep(1 * time.Second)
	}
	log.Fatalf("could not connect to Ganache at %s", rpcURL)
	return nil
}

func ensureEthBalance(ctx context.Context, client *ethclient.Client, funderPriv *ecdsa.PrivateKey, funderAddr, target ethCommon.Address) {
	bal, err := client.BalanceAt(ctx, target, nil)
	if err != nil {
		log.Fatalf("balanceAt(%s): %v", target.Hex(), err)
	}
	minWei := new(big.Int).Mul(big.NewInt(2), big.NewInt(1e18))
	if bal.Cmp(minWei) >= 0 {
		return
	}
	nonce, err := client.PendingNonceAt(ctx, funderAddr)
	if err != nil {
		log.Fatalf("funder nonce: %v", err)
	}
	topUp := new(big.Int).Mul(big.NewInt(5), big.NewInt(1e18))
	tx := types.NewTransaction(nonce, target, topUp, 21000, big.NewInt(20000000000), nil)
	chainID, err := client.NetworkID(ctx)
	if err != nil {
		chainID = big.NewInt(1337)
	}
	signedTx, err := types.SignTx(tx, types.NewEIP155Signer(chainID), funderPriv)
	if err != nil {
		log.Fatalf("sign fund tx: %v", err)
	}
	if err := client.SendTransaction(ctx, signedTx); err != nil {
		log.Fatalf("send fund tx: %v", err)
	}
	waitForReceipt(ctx, client, signedTx.Hash())
	fmt.Printf("Funded node %s with 5 ETH for gas\n", target.Hex())
}

func deployClusterNodeList(ctx context.Context, client *ethclient.Client, funderPriv *ecdsa.PrivateKey, funderAddr ethCommon.Address, spec clusterSpec) {
	privKey, err := ethCrypto.HexToECDSA(spec.deployerPriv)
	if err != nil {
		log.Fatalf("[%s] parse deployer key: %v", spec.name, err)
	}
	ownerAddr := ethCrypto.PubkeyToAddress(privKey.PublicKey)
	expectedAddr := ethCrypto.CreateAddress(ownerAddr, 0)

	code, err := client.CodeAt(ctx, expectedAddr, nil)
	if err != nil {
		log.Fatalf("[%s] check code at %s: %v", spec.name, expectedAddr.Hex(), err)
	}

	var contract *nodelist.NodeList
	var contractAddr ethCommon.Address
	if len(code) > 0 {
		contractAddr = expectedAddr
		contract, err = nodelist.NewNodeList(contractAddr, client)
		if err != nil {
			log.Fatalf("[%s] bind NodeList: %v", spec.name, err)
		}
		fmt.Printf("[%s] NodeList already deployed at %s\n", spec.name, contractAddr.Hex())
	} else {
		var tx *types.Transaction
		auth := nextTransactOpts(ctx, client, privKey, ownerAddr)
		contractAddr, tx, contract, err = nodelist.DeployNodeList(auth, client)
		if err != nil {
			log.Fatalf("[%s] deploy NodeList: %v", spec.name, err)
		}
		waitForReceipt(ctx, client, tx.Hash())
		fmt.Printf("[%s] Deployed NodeList at %s (tx: %s)\n", spec.name, contractAddr.Hex(), tx.Hash().Hex())
	}

	epochInfo, err := contract.GetEpochInfo(nil, big.NewInt(1))
	if err != nil {
		log.Fatalf("[%s] getEpochInfo: %v", spec.name, err)
	}
	if epochInfo.Id.Cmp(big.NewInt(1)) != 0 {
		auth := nextTransactOpts(ctx, client, privKey, ownerAddr)
		tx, err := contract.UpdateEpoch(
			auth,
			big.NewInt(1),
			big.NewInt(5),
			big.NewInt(3),
			big.NewInt(1),
			[]ethCommon.Address{},
			big.NewInt(0),
			big.NewInt(2),
		)
		if err != nil {
			log.Fatalf("[%s] updateEpoch: %v", spec.name, err)
		}
		waitForReceipt(ctx, client, tx.Hash())
		fmt.Printf("[%s] Initialized Epoch 1 (n=5, k=3, t=1)\n", spec.name)
	} else {
		fmt.Printf("[%s] Epoch 1 already initialized (n=%s, k=%s, t=%s)\n", spec.name, epochInfo.N, epochInfo.K, epochInfo.T)
	}

	for _, hexAddr := range spec.nodeAddresses {
		addr := ethCommon.HexToAddress(hexAddr)
		ensureEthBalance(ctx, client, funderPriv, funderAddr, addr)
		whitelisted, err := contract.IsWhitelisted(nil, big.NewInt(1), addr)
		if err != nil {
			log.Fatalf("[%s] isWhitelisted(%s): %v", spec.name, addr.Hex(), err)
		}
		if !whitelisted {
			auth := nextTransactOpts(ctx, client, privKey, ownerAddr)
			tx, err := contract.UpdateWhitelist(auth, big.NewInt(1), addr, true)
			if err != nil {
				log.Fatalf("[%s] updateWhitelist(%s): %v", spec.name, addr.Hex(), err)
			}
			waitForReceipt(ctx, client, tx.Hash())
			fmt.Printf("[%s] Whitelisted %s for Epoch 1\n", spec.name, addr.Hex())
		} else {
			fmt.Printf("[%s] Already whitelisted %s for Epoch 1\n", spec.name, addr.Hex())
		}
	}
}

func main() {
	rpcURL := flag.String("rpc", "http://127.0.0.1:8545", "Ganache JSON-RPC endpoint")
	flag.Parse()

	ctx := context.Background()
	client := dialGanache(ctx, *rpcURL)
	defer client.Close()

	funderPriv, err := ethCrypto.HexToECDSA(foundationDeployerPrivHex)
	if err != nil {
		log.Fatalf("parse funder key: %v", err)
	}
	funderAddr := ethCrypto.PubkeyToAddress(funderPriv.PublicKey)

	for _, spec := range clusters {
		deployClusterNodeList(ctx, client, funderPriv, funderAddr, spec)
	}
}
