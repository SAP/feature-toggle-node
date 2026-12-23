import { expect } from "chai";
import * as sinon from "sinon";
import * as http from "http";
import { AddressInfo } from "net";
import { describe, afterEach, before, after, it } from "mocha";
import * as logger from "../src/logger";
import { getEndpoint, parseFeatures, requestFeatureToggles, MAX_RESPONSE_BYTES, REQUEST_TIMEOUT_MS } from "../src/request";

describe("request", () => {
  let server: http.Server;
  let handler: http.RequestListener;
  let baseUrl: string;

  before((done) => {
    server = http.createServer((req, res) => handler(req, res));
    server.listen(0, "127.0.0.1", () => {
      baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      done();
    });
  });

  after((done) => {
    server.close(done);
  });

  afterEach(() => {
    sinon.restore();
  });

  const validToggle = { name: "ext.ft", disabled: false, strategies: false };

  describe("getEndpoint", () => {
    it("rejects non http(s) scheme", () => {
      sinon.stub(process, "env").value({ FTM_HOST: "file:///etc/passwd" });
      expect(() => getEndpoint()).to.throw("must use http or https");
    });

    it("rejects credentials in URL", () => {
      sinon.stub(process, "env").value({ FTM_HOST: "http://user:pass@localhost" });
      expect(() => getEndpoint()).to.throw("must not contain credentials");
    });

    it("warns on plain HTTP to non-cluster host", () => {
      sinon.stub(process, "env").value({ FTM_HOST: "http://example.com/" });
      const errorSpy = sinon.stub(logger, "logError");
      expect(getEndpoint().href).to.equal("http://example.com/v1/features");
      expect(errorSpy.callCount).to.equal(1);
    });

    it("default endpoint is in-cluster without warning", () => {
      sinon.stub(process, "env").value({});
      const errorSpy = sinon.stub(logger, "logError");
      expect(getEndpoint().hostname).to.equal("ft-manager.feature-toggle.svc.cluster.local");
      expect(errorSpy.callCount).to.equal(0);
    });
  });

  describe("parseFeatures", () => {
    it("drops malformed records", () => {
      sinon.stub(logger, "logError");
      const body = JSON.stringify({
        features: [validToggle, { name: "no.disabled", strategies: false }, { name: "bad.users", disabled: false, strategies: true, users: "a@b.c" }, null],
      });
      expect(parseFeatures(body)).to.deep.equal({ features: [validToggle] });
    });

    it("throws when features array missing", () => {
      expect(() => parseFeatures("{}")).to.throw("no features array");
    });
  });

  describe("requestFeatureToggles", () => {
    it("returns parsed toggles on 200", async () => {
      sinon.stub(process, "env").value({ FTM_HOST: baseUrl });
      handler = (req, res): void => void res.end(JSON.stringify({ features: [validToggle] }));
      expect(await requestFeatureToggles()).to.deep.equal({ features: [validToggle] });
    });

    it("returns undefined on non-2xx status", async () => {
      sinon.stub(process, "env").value({ FTM_HOST: baseUrl });
      const errorSpy = sinon.stub(logger, "logError");
      handler = (req, res): void => {
        res.statusCode = 500;
        res.end(JSON.stringify({ features: [validToggle] }));
      };
      expect(await requestFeatureToggles()).to.be.undefined;
      expect(errorSpy.args[0][0]).to.contain("status 500");
    });

    it("returns undefined when response is too large", async () => {
      sinon.stub(process, "env").value({ FTM_HOST: baseUrl });
      const errorSpy = sinon.stub(logger, "logError");
      handler = (req, res): void => {
        res.on("error", () => undefined);
        res.end(Buffer.alloc(MAX_RESPONSE_BYTES + 1, " "));
      };
      expect(await requestFeatureToggles()).to.be.undefined;
      expect(errorSpy.args[0][0]).to.contain("exceeds");
    });

    it("returns undefined when body is not complete within the total deadline", async () => {
      sinon.stub(process, "env").value({ FTM_HOST: baseUrl });
      const errorSpy = sinon.stub(logger, "logError");
      const clock = sinon.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      handler = (req, res): void => {
        res.write("{"); // slow drip: never ends
        setImmediate(() => clock.tick(REQUEST_TIMEOUT_MS));
      };
      expect(await requestFeatureToggles()).to.be.undefined;
      expect(errorSpy.args[0][0]).to.contain("timed out");
    });

    it("returns undefined on invalid JSON", async () => {
      sinon.stub(process, "env").value({ FTM_HOST: baseUrl });
      sinon.stub(logger, "logError");
      handler = (req, res): void => void res.end("not json");
      expect(await requestFeatureToggles()).to.be.undefined;
    });
  });
});
