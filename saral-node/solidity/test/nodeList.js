const NodeList = artifacts.require("./NodeList.sol");

contract("Node List", function(accounts) {
  let NodeListInstance;

  before(async () => {
    NodeListInstance = await NodeList.deployed();
  });

  it("whitelists nodes and checks isWhitelisted", async () => {
    await NodeListInstance.updateWhitelist(1, accounts[0], true);
    const result = await NodeListInstance.isWhitelisted(1, accounts[0]);
    assert.strictEqual(result, true);
  });

  it("registers a whitelisted node and rejects non-whitelisted accounts", async () => {
    await NodeListInstance.updateEpoch(99, 5, 3, 1, [], 1, 100);
    await NodeListInstance.updateWhitelist(99, accounts[1], true);

    await NodeListInstance.listNode(
      99,
      "127.0.0.1:18099",
      "123",
      "456",
      "tcp://127.0.0.1:26699",
      "/ip4/127.0.0.1/tcp/1099/ipfs/test",
      { from: accounts[1] }
    );

    const nodes = await NodeListInstance.getNodes(99);
    assert.strictEqual(nodes.length, 1);
    assert.strictEqual(nodes[0], accounts[1]);

    const details = await NodeListInstance.getNodeDetails(accounts[1]);
    assert.strictEqual(details.declaredIp, "127.0.0.1:18099");
    assert.strictEqual(details.position.toString(), "1");

    let rejected = false;
    try {
      await NodeListInstance.listNode(
        99,
        "127.0.0.1:18098",
        "1",
        "2",
        "tcp://127.0.0.1:26698",
        "/ip4/127.0.0.1/tcp/1098/ipfs/bad",
        { from: accounts[2] }
      );
    } catch (err) {
      rejected = true;
    }
    assert.strictEqual(rejected, true, "expected non-whitelisted listNode to revert");
  });

  it("tracks epoch PSS status transitions only from owner", async () => {
    await NodeListInstance.updatePssStatus(1, 99, 1);
    const status = await NodeListInstance.getPssStatus(1, 99);
    assert.strictEqual(status.toString(), "1");

    let nonOwnerRejected = false;
    try {
      await NodeListInstance.updatePssStatus(1, 99, 2, { from: accounts[2] });
    } catch (err) {
      nonOwnerRejected = true;
    }
    assert.strictEqual(nonOwnerRejected, true, "expected non-owner updatePssStatus to revert");
  });
});
