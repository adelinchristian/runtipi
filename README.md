# Example App Store Template

This repository serves as a template for creating your own custom app store for the Runtipi platform. Use this as a starting point to create and share your own collection of applications.

## Repository Structure

- **apps/**: Contains individual app directories

  - Each app has its own folder (e.g., `whoami/`) with the following structure:
    - `config.json`: App configuration file
    - `docker-compose.yml`: Docker Compose services with `x-runtipi` metadata
    - `metadata/`: Contains app visuals and descriptions
      - `description.md`: Markdown description of the app
      - `logo.jpg`: App logo image

- **__tests__/**: Contains test files for the app store

  - `apps.test.ts`: Test suite for validating apps

## Getting Started

This app store requires Runtipi 4.7.0 or later. Each app uses a YAML dynamic-compose file; image version comments record the corresponding app version metadata. Floating tags such as `latest` can move independently of those comments.

Container names are fixed to the app ID, with distinct names for auxiliary services. Docker requires container names to be unique across the host, so another container or app store using the same name will cause a conflict.

This repository is intended to serve as a template for creating your own app store. Follow these steps to get started:

1. Click the "Use this template" button to create a new repository based on this template
2. Customize the apps or add your own app folders in the `apps/` directory
3. Test your app store by using it with Runtipi

## Documentation

For detailed instructions on creating your own app store, please refer to the official guide:
[Create Your Own App Store Guide](https://runtipi.io/docs/guides/create-your-own-app-store)
