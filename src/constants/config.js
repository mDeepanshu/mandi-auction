const config = {
  apiBaseUrl: process.env.REACT_APP_API_URL,
  // apiBaseUrl: 'http://localhost:8083/mandi/',
  mandiLambdaApiUrl: process.env.REACT_APP_MANDI_LAMBDA_API_URL,
  // (The default crate for TYPE auctions with CRATE off is the server's
  // crate.is_default; the app just leaves crate_id out.)
};

export default config;