package dkgnode

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/torusresearch/bijson"
	pcmn "github.com/torusresearch/torus-node/common"
)

func TestExtendedVerifierIDResolution(t *testing.T) {
	baseID := "alice@example.com"
	tssExtendedID := baseID + "\x15default\x160"
	nodeDelimExtendedID := baseID + pcmn.Delimiter2 + "default" + pcmn.Delimiter3 + "1"

	// Valid resolution cases
	resolved, err := resolveExtendedVerifierID(baseID, "")
	require.NoError(t, err)
	assert.Equal(t, baseID, resolved)

	resolved, err = resolveExtendedVerifierID(baseID, baseID)
	require.NoError(t, err)
	assert.Equal(t, baseID, resolved)

	resolved, err = resolveExtendedVerifierID(baseID, tssExtendedID)
	require.NoError(t, err)
	assert.Equal(t, tssExtendedID, resolved)

	resolved, err = resolveExtendedVerifierID(baseID, nodeDelimExtendedID)
	require.NoError(t, err)
	assert.Equal(t, nodeDelimExtendedID, resolved)

	// Allow omitted verifier_id when extended_verifier_id is directly supplied (KeyAssign / VerifierLookup)
	resolved, err = resolveExtendedVerifierID("", tssExtendedID)
	require.NoError(t, err)
	assert.Equal(t, tssExtendedID, resolved)

	// Invalid / cross-identity cases
	assert.False(t, isValidExtendedVerifierID(baseID, "mallory@example.com\x15default\x160"))
	assert.False(t, isValidExtendedVerifierID(baseID, baseID+"evil\x15default\x160"))
	assert.False(t, isValidExtendedVerifierID("", tssExtendedID))

	_, err = resolveExtendedVerifierID(baseID, "mallory@example.com\x15default\x160")
	assert.Error(t, err)

	_, err = resolveExtendedVerifierID("", "")
	assert.Error(t, err)
}

func TestExtendedVerifierJSONParamsAndValidation(t *testing.T) {
	extID := "user@example.com\u0015default\u00160"

	assignJSON, err := json.Marshal(map[string]string{
		"verifier":             "test",
		"verifier_id":          "user@example.com",
		"extended_verifier_id": extID,
	})
	require.NoError(t, err)
	var kp KeyAssignParams
	require.NoError(t, bijson.Unmarshal(assignJSON, &kp))
	assert.Equal(t, extID, kp.ExtendedVerifierID)

	var vp VerifierLookupParams
	require.NoError(t, bijson.Unmarshal(assignJSON, &vp))
	assert.Equal(t, extID, vp.ExtendedVerifierID)

	shareJSON, err := json.Marshal(map[string]interface{}{
		"idtoken":              "blublu:nonce-1",
		"verifieridentifier":   "test",
		"extended_verifier_id": extID,
		"nodesignatures":       []interface{}{},
	})
	require.NoError(t, err)
	var sr ShareRequestItem
	require.NoError(t, bijson.Unmarshal(shareJSON, &sr))
	assert.Equal(t, extID, sr.ExtendedVerifierID)
	assert.Equal(t, "blublu:nonce-1", sr.IDToken)

	// Verify KeyAssignHandler rejects mismatched extended_verifier_id with -32602
	badPayload := bijson.RawMessage(`{"verifier":"test","verifier_id":"alice@example.com","extended_verifier_id":"bob@example.com\u0015default\u00160"}`)
	res, rpcErr := (KeyAssignHandler{}).ServeJSONRPC(context.Background(), &badPayload)
	assert.Nil(t, res)
	require.NotNil(t, rpcErr)
	assert.Equal(t, -32602, int(rpcErr.Code))

	// Verify KeyAssignHandler rejects empty verifier_id + empty extended_verifier_id with -32602
	emptyPayload := bijson.RawMessage(`{"verifier":"test","verifier_id":""}`)
	res, rpcErr = (KeyAssignHandler{}).ServeJSONRPC(context.Background(), &emptyPayload)
	assert.Nil(t, res)
	require.NotNil(t, rpcErr)
	assert.Equal(t, -32602, int(rpcErr.Code))

	// Verify VerifierLookupHandler rejects mismatched extended_verifier_id with -32602
	res, rpcErr = (VerifierLookupHandler{}).ServeJSONRPC(context.Background(), &badPayload)
	assert.Nil(t, res)
	require.NotNil(t, rpcErr)
	assert.Equal(t, -32602, int(rpcErr.Code))
}

