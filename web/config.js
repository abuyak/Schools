/* Where the backend is, and which copy of the site this is. This committed file is the REAL site's. The test site's deploy
   (.github/workflows/deploy-test.yml) writes its own copy of this file into the test bucket, so a test copy never uses the live backend. */
window.SS_CONFIG = {
  api: "https://ep6az35owvnis2c6n6wcl7axyy0elrlh.lambda-url.eu-west-2.on.aws",
  env: "prod"
};
