module.exports = {
  apps: [
    {
      name: "sanhe-aigc",
      cwd: "C:\\woerma\\xinbanben\\ui_change\\sanhe-aigc",
      script: "C:\\woerma\\xinbanben\\ui_change\\sanhe-aigc\\node_modules\\next\\dist\\bin\\next",
      args: "start -p 3000 -H 0.0.0.0",
      interpreter: "node",
      env: {
        NODE_ENV: "production"
      }
    }
  ]
};