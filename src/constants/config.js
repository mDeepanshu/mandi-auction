const config = {
  apiBaseUrl: process.env.REACT_APP_API_URL,
  // apiBaseUrl: 'http://localhost:8083/mandi/',
  mandiLambdaApiUrl: process.env.REACT_APP_MANDI_LAMBDA_API_URL,
  // crate issued for TYPE auctions while the CRATE switch is off (see .env)
  defaultCrateId: Number(process.env.REACT_APP_DEFAULT_CRATE_ID) || null,
};

export default config;