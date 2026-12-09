import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GithubConnection } from "./intake-desk";

test("an existing machine login identifies the CLI account and still offers a browser PAT", () => {
  const html = renderToStaticMarkup(createElement(GithubConnection, { connection: {
    gh: { ghInstalled: true, ghAuthenticated: true, ghUser: "owner", login: {
      status: "idle", userCode: null, verificationUri: null, error: null,
    } },
    user: "owner", credential: null, accessKey: "0:owner", statusError: "",
    retry() {}, updateLogin() {}, setCredential() {},
  } }));
  const visible = html.replace(/<[^>]*>/g, "");
  assert.match(visible, /@owner · 이 컴퓨터의 GitHub CLI/);
  assert.match(visible, /다른 계정의 PAT로 전환/);
});
