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
	name          string
	deployerPriv  string
	nodeAddresses []string
}

var clusters = []clusterSpec{
	{
		name:         "foundation",
		deployerPriv: foundationDeployerPrivHex,
		nodeAddresses: []string{
			"0xc2902de6a6e50a6c6bde8cbb05889bc002403c0d",
			"0x068203823c94ed210425dbc09ee4fc779ce1291f",
			"0xe9511f52aef16fa9765cc9f80a414f9e6c047704",
			"0xb01fb91f9b9c63405b2b36f529952121af1e3162",
			"0x83dad135a63e351b47cb4174d44d6adde206e1d1",
		},
	},
	{
		name:         "public",
		deployerPriv: publicDeployerPrivHex,
		nodeAddresses: []string{
			"0x0970e23d22cc9eb4ff87249fb0e265f968c645ad",
			"0xbdf36eb5d0c0319fa044654c43c6a1c3833eefa4",
			"0x394eee076dc7a7949e059f6ba60194cef5bdd5a5",
			"0x549f376e092cdc5b259c6ebb2b3f1f53a78370f9",
			"0x284f0e92e12c2831ef5f11f670d4e5a6578ce598",
		},
	},
	{
		name:         "private",
		deployerPriv: privateDeployerPrivHex,
		nodeAddresses: []string{
			"0xa36b2e07a9d6b2e36caa6e72788dd5a7f4af7e60",
			"0x6aa91e35cccb7242ade143800e76fd9dab52b79e",
			"0x1fc76f207375a92cf6e486263ca4a764a2ff65cb",
			"0xe786aa04d8e460b4ed1b598e92914740c3145473",
			"0x7e29aae1ac20a07d6fada15cf89881b302426792",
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
