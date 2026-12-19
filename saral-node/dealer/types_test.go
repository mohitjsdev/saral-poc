package dealer

import (
	"math/big"
	"strconv"
	"strings"
	"testing"
	"time"

	ethCrypto "github.com/ethereum/go-ethereum/crypto"
	"github.com/torusresearch/bijson"
	"github.com/torusresearch/torus-common/common"
	"github.com/torusresearch/torus-common/crypto"
	pcmn "github.com/torusresearch/torus-node/common"
	"github.com/torusresearch/torus-node/config"
)

func init() {
	if config.GlobalMutableConfig == nil {
		config.GlobalConfig = &config.Config{ValidateDealer: true}
		config.GlobalMutableConfig = config.InitMutableConfig(config.GlobalConfig)
	}
}

func TestDealerMessageSerializationAndValidation(t *testing.T) {
	priv, err := ethCrypto.GenerateKey()
	if err != nil {
		t.Fatalf("GenerateKey failed: %v", err)
	}
	pub := common.Point{X: *priv.PublicKey.X, Y: *priv.PublicKey.Y}

	d := MsgUpdateCommitment{
		KeyIndex: *big.NewInt(1),
		TMessage: TMessage{
			Timestamp: strconv.FormatInt(time.Now().Unix(), 10),
			Message:   strings.Join([]string{"mug00", "updateCommitment"}, pcmn.Delimiter1),
		},
		Commitment: [][]common.Point{{{X: *big.NewInt(0), Y: *big.NewInt(0)}}},
	}
	if !d.Validate() {
		t.Fatalf("expected valid MsgUpdateCommitment")
	}

	byt, err := bijson.Marshal(d)
	if err != nil {
		t.Fatalf("bijson.Marshal commitment failed: %v", err)
	}
	sig := crypto.SignData(byt, priv)
	dealerMessage := Message{
		Method:    "updateCommitment",
		KeyIndex:  d.KeyIndex,
		PubKey:    pub,
		Data:      byt,
		Signature: sig.Raw,
	}
	if !dealerMessage.Validate(pub) {
		t.Fatalf("expected valid dealer.Message signature to verify")
	}

	raw, err := bijson.Marshal(dealerMessage)
	if err != nil {
		t.Fatalf("bijson.Marshal dealerMessage failed: %v", err)
	}
	var decoded Message
	if err := bijson.Unmarshal(raw, &decoded); err != nil {
		t.Fatalf("bijson.Unmarshal dealerMessage failed: %v", err)
	}
	if !decoded.Validate(pub) {
		t.Fatalf("expected round-tripped dealer.Message signature to verify")
	}

	// Verify invalid signatures and mismatched public keys are rejected
	badSig := make([]byte, len(sig.Raw))
	copy(badSig, sig.Raw)
	badSig[0] ^= 0xff
	tampered := decoded
	tampered.Signature = badSig
	if tampered.Validate(pub) {
		t.Fatalf("expected tampered signature to be rejected")
	}
	wrongPub := common.Point{X: *big.NewInt(1), Y: *big.NewInt(2)}
	if decoded.Validate(wrongPub) {
		t.Fatalf("expected mismatched public key to be rejected")
	}

	// Verify MsgUpdateShare validation rejects bad prefixes and accepts valid payload
	shareMsg := MsgUpdateShare{
		KeyIndex: *big.NewInt(1),
		TMessage: TMessage{
			Timestamp: strconv.FormatInt(time.Now().Unix(), 10),
			Message:   strings.Join([]string{"mug00", "updateShare"}, pcmn.Delimiter1),
		},
		Si:      *big.NewInt(12345),
		Siprime: *big.NewInt(67890),
	}
	if !shareMsg.Validate() {
		t.Fatalf("expected valid MsgUpdateShare")
	}
	badShare := shareMsg
	badShare.TMessage.Message = "badprefix" + pcmn.Delimiter1 + "updateShare"
	if badShare.Validate() {
		t.Fatalf("expected bad prefix MsgUpdateShare to fail validation")
	}
}
