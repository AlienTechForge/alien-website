/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  // 解決 hydration 警告問題
  reactStrictMode: true,
};

module.exports = nextConfig;
