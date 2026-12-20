REPO_ROOT := $(abspath $(dir $(firstword $(MAKEFILE_LIST)))/../..)
build-SharedDomainLayer:
	python3 "$(REPO_ROOT)/layers/shared_deps/build_layer.py" "$(ARTIFACTS_DIR)"
