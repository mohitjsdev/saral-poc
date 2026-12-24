package dkgnode

import (
	"fmt"
	"math/big"
	"strconv"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/torusresearch/torus-common/common"
	"github.com/torusresearch/torus-common/secp256k1"
)

func testPoint(k int64) common.Point {
	x, y := secp256k1.Curve.ScalarBaseMult(big.NewInt(k).Bytes())
	return common.Point{X: *x, Y: *y}
}

func testNodeKey(node int64) common.Point {
	return testPoint(100 + node)
}

// testCommitmentSignature is what node returns for a CommitmentRequest of the token to tempKey.
func testCommitmentSignature(node int64, tokenCommitment string, tempKey common.Point) ValidatedNodeSignature {
	data := CommitmentRequestResultData{
		MessagePrefix:      "mug00",
		TokenCommitment:    tokenCommitment,
		TempPubX:           fmt.Sprintf("%064s", tempKey.X.Text(16)),
		TempPubY:           fmt.Sprintf("%064s", tempKey.Y.Text(16)),
		VerifierIdentifier: "google",
		TimeSigned:         strconv.FormatInt(1766000000+node, 10),
	}
	nodeKey := testNodeKey(node)
	return ValidatedNodeSignature{
		NodeSignature: NodeSignature{
			Signature:   "signature",
			Data:        data.ToString(),
			NodePubKeyX: nodeKey.X.Text(16),
			NodePubKeyY: nodeKey.Y.Text(16),
		},
		NodeIndex: *big.NewInt(node),
	}
}

func TestSelectSignedCommitment(t *testing.T) {
	const threshold = 3
	self := testNodeKey(1)
	mine := testPoint(7)
	other := testPoint(8)

	t.Run("returns the committed temp key and ignores other data", func(t *testing.T) {
		sigs := []ValidatedNodeSignature{
			{NodeSignature: NodeSignature{Data: "unparseable"}, NodeIndex: *big.NewInt(5)},
			testCommitmentSignature(1, "token", mine),
			testCommitmentSignature(2, "token", mine),
			testCommitmentSignature(3, "token", mine),
			testCommitmentSignature(4, "token", other),
		}
		data, key, err := selectSignedCommitment(sigs, threshold, self)
		require.NoError(t, err)
		assert.Equal(t, "token", data.TokenCommitment)
		assert.Equal(t, "google", data.VerifierIdentifier)
		assert.Equal(t, 0, key.X.Cmp(&mine.X))
		assert.Equal(t, 0, key.Y.Cmp(&mine.Y))
	})

	t.Run("counts each node once", func(t *testing.T) {
		sigs := []ValidatedNodeSignature{
			testCommitmentSignature(1, "token", mine),
			testCommitmentSignature(1, "token", mine),
			testCommitmentSignature(1, "token", mine),
			testCommitmentSignature(2, "token", mine),
		}
		_, _, err := selectSignedCommitment(sigs, threshold, self)
		require.Error(t, err)
		assert.Contains(t, err.Error(), "2 distinct nodes, need 3")
	})

	t.Run("requires this node's signature", func(t *testing.T) {
		sigs := []ValidatedNodeSignature{
			testCommitmentSignature(2, "token", mine),
			testCommitmentSignature(3, "token", mine),
			testCommitmentSignature(4, "token", mine),
		}
		_, _, err := selectSignedCommitment(sigs, threshold, self)
		require.Error(t, err)
		assert.Contains(t, err.Error(), "not signed by this node")
	})

	t.Run("refuses signatures on two commitments that both qualify", func(t *testing.T) {
		sigs := []ValidatedNodeSignature{
			testCommitmentSignature(1, "token", mine),
			testCommitmentSignature(2, "token", mine),
			testCommitmentSignature(3, "token", mine),
			testCommitmentSignature(1, "token", other),
			testCommitmentSignature(4, "token", other),
			testCommitmentSignature(5, "token", other),
		}
		_, _, err := selectSignedCommitment(sigs, threshold, self)
		require.Error(t, err)
		assert.Contains(t, err.Error(), "more than one commitment")
	})

	t.Run("rejects a temp key that is not on the curve", func(t *testing.T) {
		offCurve := common.Point{X: *big.NewInt(1), Y: *big.NewInt(1)}
		sigs := []ValidatedNodeSignature{
			testCommitmentSignature(1, "token", offCurve),
			testCommitmentSignature(2, "token", offCurve),
			testCommitmentSignature(3, "token", offCurve),
		}
		_, _, err := selectSignedCommitment(sigs, threshold, self)
		require.Error(t, err)
		assert.Contains(t, err.Error(), "invalid temporary public key")
	})
}
