export default {
  output: "export",
  basePath: "/fleet-sourcing",
  trailingSlash: true,
  experimental: { cpus: 2 },
  generateBuildId: async () => "fleet-v2",
};
