# conways-gameoflife-api

[![CI](https://github.com/thalesd/conways-gameoflife-api/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/thalesd/conways-gameoflife-api/actions/workflows/ci.yml)

An API for simulating Conway's Game of Life, with a web page to draw boards and watch them evolve.

![A glider gun firing gliders, then a random board evolving](docs/demo.gif)

## Running

Requires the .NET 9 SDK.

```
dotnet run --project Conways_GameOfLife_API
```

Then open http://localhost:5020. The SQLite database is created on the first run.

## License

[MIT](LICENSE) © Thales Donizetti Marukawa de Oliveira
