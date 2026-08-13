/** PM2: one process — FastAPI serves API + static UI from out/ */
module.exports = {
  apps: [
    {
      name: 'shopaymail',
      cwd: __dirname,
      script: 'backend/main.py',
      interpreter: 'python3',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '500M',
      env: {
        PORT: '8000',
      },
    },
  ],
};
